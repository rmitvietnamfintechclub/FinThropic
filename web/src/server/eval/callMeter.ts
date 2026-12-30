import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { z } from "zod";
import type { AiModelId } from "@/server/ai/constants/gateway.constants";
import { MODEL_PRICES, VND_PER_USD } from "@/server/ai/constants/prices.constants";

/** The models a run may call: the host each one must be called on, and its largest reply. */
const METERED: Record<string, { id: AiModelId; host: string; maxOutputTokens: number }> = {
  "gpt-6-luna": {
    id: "openai-compatible:gpt-6-luna",
    host: "api.openai.com",
    maxOutputTokens: 128_000,
  },
  "gemini-embedding-001": {
    id: "google:gemini-embedding-001",
    host: "generativelanguage.googleapis.com",
    maxOutputTokens: 0,
  },
};

const STAGES = ["embed", "rewrite", "rerank", "answer", "other"] as const;
export type CallStage = (typeof STAGES)[number];

const callStartSchema = z.object({
  type: z.literal("start"),
  id: z.int(),
  questionId: z.string().nullable(),
  stage: z.enum(STAGES),
  model: z.string(),
  startedAt: z.string(),
  /** The most this call can cost. It stays booked when the provider never says the real price. */
  reservedVnd: z.number(),
});
const callEndSchema = z.object({
  type: z.literal("end"),
  id: z.int(),
  /** no_response: the call was cut off by its time limit or by the network. */
  status: z.enum(["ok", "http_error", "no_response"]),
  httpStatus: z.int().nullable(),
  requestId: z.string().nullable(),
  inputTokens: z.number().nullable(),
  cachedInputTokens: z.number().nullable(),
  outputTokens: z.number().nullable(),
  reasoningTokens: z.number().nullable(),
  vnd: z.number(),
  /** False when `vnd` is the reserved ceiling, not a price from the token count. */
  exact: z.boolean(),
  ms: z.number(),
});
const callLineSchema = z.discriminatedUnion("type", [callStartSchema, callEndSchema]);
export type CallStart = z.infer<typeof callStartSchema>;
export type CallEnd = z.infer<typeof callEndSchema>;

/** Thrown instead of making a call. The pipeline may swallow it, so the runner also reads `stopReason`. */
export class CallRefused extends Error {
  override name = "CallRefused";
}

const stages = new AsyncLocalStorage<CallStage>();
/** Names the step that makes the calls inside `task`, for the log. */
export const duringStage = <T>(stage: CallStage, task: () => Promise<T>): Promise<T> =>
  stages.run(stage, task);

const usageSchema = z.object({
  usage: z.object({
    prompt_tokens: z.number(),
    completion_tokens: z.number(),
    prompt_tokens_details: z.object({ cached_tokens: z.number().nullish() }).nullish(),
    completion_tokens_details: z.object({ reasoning_tokens: z.number().nullish() }).nullish(),
  }),
});

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function readLog(path: string): (CallStart | CallEnd)[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => callLineSchema.parse(JSON.parse(line)));
}

/**
 * Wraps `fetch` so that every provider call, retries included, is logged and paid from one budget.
 * A call is refused when its highest possible price does not fit in what is left, so the total can
 * never pass `maxVnd`. The log is read back at the start: a run that continues keeps its bill.
 * It holds ids, numbers and model names only, never a question, a prompt or an answer.
 */
export class CallMeter {
  questionId: string | null = null;
  stopReason: string | null = null;
  private nextId = 1;
  private readonly booked = new Map<number, number>();

  constructor(
    private readonly send: (...args: Parameters<typeof fetch>) => Promise<Response>,
    private readonly logPath: string,
    readonly maxVnd: number,
  ) {
    for (const line of readLog(logPath)) {
      this.booked.set(line.id, line.type === "start" ? line.reservedVnd : line.vnd);
      this.nextId = Math.max(this.nextId, line.id + 1);
    }
  }

  /** What the calls so far cost at most: real prices, plus the ceiling of every unknown one. */
  get spentVnd(): number {
    return [...this.booked.values()].reduce((sum, vnd) => sum + vnd, 0);
  }

  private refuse(reason: string): never {
    this.stopReason ??= reason;
    throw new CallRefused(reason);
  }

  private log(line: CallStart | CallEnd): void {
    this.booked.set(line.id, line.type === "start" ? line.reservedVnd : line.vnd);
    appendFileSync(this.logPath, `${JSON.stringify(line)}\n`);
  }

  /** The highest price of a request, or a refusal when it cannot be known. */
  private plan(input: Parameters<typeof fetch>[0], init: Parameters<typeof fetch>[1]) {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (typeof init?.body !== "string") {
      return this.refuse(`the call to ${url.hostname} has no readable body`);
    }
    const body = parseJson(init.body) as Record<string, unknown> | undefined;
    const model = String(body?.model ?? /models\/([^:/]+)/.exec(url.pathname)?.[1]).replace(
      /^models\//,
      "",
    );
    const metered = METERED[model];
    const price = metered === undefined ? undefined : MODEL_PRICES[metered.id];
    if (metered?.host !== url.hostname || price === undefined) {
      return this.refuse(`no known price for ${model} on ${url.hostname}`);
    }
    if (init.body.includes("RETRIEVAL_DOCUMENT")) {
      return this.refuse("a document would be embedded again: use its stored vector");
    }
    const toVnd = (inputTokens: number, outputTokens: number) =>
      ((inputTokens * price.input + outputTokens * price.output) / 1e6) * VND_PER_USD;
    // A token stands for at least one byte of text, so the size of the request is never too low.
    const inputLimit = Buffer.byteLength(init.body);
    const outputLimit = Number(
      body?.max_completion_tokens ?? body?.max_tokens ?? metered.maxOutputTokens,
    );
    return { model, toVnd, inputLimit, outputLimit, reservedVnd: toVnd(inputLimit, outputLimit) };
  }

  readonly fetch = async (...[input, init]: Parameters<typeof fetch>): Promise<Response> => {
    if (this.stopReason) this.refuse(this.stopReason);
    const { model, toVnd, inputLimit, outputLimit, reservedVnd } = this.plan(input, init);
    if (this.spentVnd + reservedVnd > this.maxVnd) {
      this.refuse(
        `budget: ${this.spentVnd.toFixed(0)} of ${this.maxVnd} VND used, the next call may cost ${reservedVnd.toFixed(0)}`,
      );
    }

    const id = this.nextId++;
    const started = performance.now();
    this.log({
      type: "start",
      id,
      questionId: this.questionId,
      stage: stages.getStore() ?? "other",
      model,
      startedAt: new Date().toISOString(),
      reservedVnd,
    });
    const end = (result: Partial<CallEnd> & Pick<CallEnd, "status" | "vnd" | "exact">) =>
      this.log({
        type: "end",
        id,
        httpStatus: null,
        requestId: null,
        inputTokens: null,
        cachedInputTokens: null,
        outputTokens: null,
        reasoningTokens: null,
        ms: Math.round(performance.now() - started),
        ...result,
      });

    let response: Response;
    let text: string;
    try {
      response = await this.send(input, init);
      text = await response.text();
    } catch (error) {
      end({ status: "no_response", vnd: reservedVnd, exact: false });
      throw error;
    }
    const received = {
      httpStatus: response.status,
      requestId: response.headers.get("x-request-id"),
    };
    const usage = usageSchema.safeParse(parseJson(text)).data?.usage;
    if (!response.ok) {
      // A refused request (4xx) is not billed. After a server error nobody knows, so it stays booked.
      const known = response.status < 500;
      end({ ...received, status: "http_error", vnd: known ? 0 : reservedVnd, exact: known });
    } else if (usage) {
      end({
        ...received,
        status: "ok",
        inputTokens: usage.prompt_tokens,
        cachedInputTokens: usage.prompt_tokens_details?.cached_tokens ?? null,
        outputTokens: usage.completion_tokens,
        reasoningTokens: usage.completion_tokens_details?.reasoning_tokens ?? null,
        vnd: toVnd(usage.prompt_tokens, usage.completion_tokens),
        exact: true,
      });
      if (usage.prompt_tokens > inputLimit || usage.completion_tokens > outputLimit) {
        this.stopReason ??= "a call used more tokens than its limit, so the budget is not safe";
      }
    } else {
      end({ ...received, status: "ok", vnd: reservedVnd, exact: false });
    }
    const headers = new Headers(response.headers);
    // The text is already decoded, so the size and encoding of the original no longer apply.
    headers.delete("content-encoding");
    headers.delete("content-length");
    return new Response(text, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  };
}

/** Per step: calls, failures, tokens and price, from the log. */
export function summarizeCalls(logPath: string) {
  const lines = readLog(logPath);
  const starts = lines.filter((line) => line.type === "start");
  const ends = new Map(lines.filter((line) => line.type === "end").map((line) => [line.id, line]));
  return Object.fromEntries(
    [...Map.groupBy(starts, (start) => start.stage)].map(([stage, calls]) => {
      const finished = calls.flatMap((call) => ends.get(call.id) ?? []);
      const count = (status: CallEnd["status"]) =>
        finished.filter((end) => end.status === status).length;
      const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
      const exact = finished.filter((end) => end.exact);
      const known = new Set(exact.map((end) => end.id));
      return [
        stage,
        {
          calls: calls.length,
          ok: count("ok"),
          httpErrors: count("http_error"),
          noResponse: calls.length - count("ok") - count("http_error"),
          inputTokens: sum(finished.map((end) => end.inputTokens ?? 0)),
          outputTokens: sum(finished.map((end) => end.outputTokens ?? 0)),
          exactVnd: sum(exact.map((end) => end.vnd)),
          /** The most the calls without a token count can have cost. */
          unknownVndAtMost: sum(
            calls.filter((call) => !known.has(call.id)).map((call) => call.reservedVnd),
          ),
        },
      ];
    }),
  );
}
