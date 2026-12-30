import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CallMeter, CallRefused, duringStage, summarizeCalls } from "./callMeter";
import { openProgress } from "./progress";

const CHAT_URL = "https://api.openai.com/v1/chat/completions";
const EMBED_URL =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent";
const PRIVATE = "a private question";
const chat = (extra: object = {}) => ({
  method: "POST",
  body: JSON.stringify({
    model: "gpt-6-luna",
    messages: [{ role: "user", content: PRIVATE }],
    max_completion_tokens: 100,
    ...extra,
  }),
});
const reply = (body: object, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "x-request-id": "req_1" } });
const usage = { usage: { prompt_tokens: 40, completion_tokens: 10 } };
const PRICE = ((40 * 0.125 + 10 * 0.5) / 1e6) * 26_500;

describe("CallMeter", () => {
  let dir: string;
  let log: string;
  const send = vi.fn(async () => reply(usage));
  const lines = () =>
    readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>);

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "call-meter-"));
    log = join(dir, "calls.jsonl");
    send.mockReset().mockImplementation(async () => reply(usage));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("logs step, question, request id, tokens and price, and never the text", async () => {
    const meter = new CallMeter(send, log, 1_000);
    meter.questionId = "q1";
    const response = await duringStage("answer", () => meter.fetch(CHAT_URL, chat()));

    expect(await response.json()).toEqual(usage);
    expect(lines()).toMatchObject([
      { type: "start", questionId: "q1", stage: "answer", model: "gpt-6-luna" },
      { type: "end", requestId: "req_1", inputTokens: 40, outputTokens: 10, exact: true },
    ]);
    expect(meter.spentVnd).toBeCloseTo(PRICE);
    expect(readFileSync(log, "utf8")).not.toContain(PRIVATE);
    expect(summarizeCalls(log)).toMatchObject({ answer: { calls: 1, ok: 1, inputTokens: 40 } });
  });

  it("refuses the call that could pass the budget, and every call after it", async () => {
    const meter = new CallMeter(send, log, 3);
    await meter.fetch(CHAT_URL, chat());
    // With no output limit of its own, the request may cost the model's longest answer.
    await expect(meter.fetch(CHAT_URL, chat({ max_completion_tokens: undefined }))).rejects.toThrow(
      CallRefused,
    );
    await expect(meter.fetch(CHAT_URL, chat())).rejects.toThrow("budget");
    expect(send).toHaveBeenCalledTimes(1);
    expect(meter.spentVnd).toBeLessThanOrEqual(3);
  });

  it("counts calls that run at the same time before they are paid", async () => {
    const meter = new CallMeter(send, log, 2);
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => meter.fetch(CHAT_URL, chat())),
    );
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it.each<[string, () => Promise<Response>, object, boolean]>([
    ["a timeout", () => Promise.reject(new Error("aborted")), { status: "no_response" }, true],
    ["a server error", async () => reply({}, 503), { httpStatus: 503, exact: false }, true],
    ["a refused request", async () => reply({}, 429), { httpStatus: 429, vnd: 0 }, false],
  ])("books %s", async (_name, answer, logged, booked) => {
    send.mockImplementation(answer);
    const meter = new CallMeter(send, log, 1_000);
    await meter.fetch(CHAT_URL, chat()).catch(() => {});
    expect(lines()[1]).toMatchObject(logged);
    expect(meter.spentVnd > 0).toBe(booked);
  });

  it.each([
    ["a document embedding", EMBED_URL, { taskType: "RETRIEVAL_DOCUMENT" }, "stored vector"],
    ["an unknown model", CHAT_URL, { model: "other" }, "no known price"],
    ["a known model on another host", "https://example.com/v1", {}, "no known price"],
  ])("refuses %s", async (_name, url, extra, reason) => {
    const meter = new CallMeter(send, log, 1_000);
    const body = url === EMBED_URL ? { body: JSON.stringify(extra) } : chat(extra);
    await expect(meter.fetch(url, body)).rejects.toThrow(reason);
    expect(send).not.toHaveBeenCalled();
    expect(meter.stopReason).toContain(reason);
  });

  it("keeps the bill of a run that continues, unfinished calls included", async () => {
    await new CallMeter(send, log, 1_000).fetch(CHAT_URL, chat());
    send.mockImplementation(() => new Promise(() => {}));
    void new CallMeter(send, log, 1_000).fetch(CHAT_URL, chat());
    const [, , open] = lines();
    expect(new CallMeter(send, log, 1_000).spentVnd).toBeCloseTo(PRICE + Number(open.reservedVnd));
  });

  it("stops when a call used more tokens than its limit", async () => {
    send.mockImplementation(async () =>
      reply({ usage: { prompt_tokens: 9_999, completion_tokens: 1 } }),
    );
    const meter = new CallMeter(send, log, 1_000);
    await meter.fetch(CHAT_URL, chat());
    expect(meter.stopReason).toContain("more tokens");
  });

  it("continues only the same run", () => {
    const meter = new CallMeter(send, log, 1_000);
    const path = join(dir, "progress.jsonl");
    openProgress(path, "run-a", meter, false);
    expect(() => openProgress(path, "run-a", meter, false)).toThrow("--resume");
    expect(() => openProgress(path, "run-b", meter, true)).toThrow("other code");
    expect(openProgress(path, "run-a", meter, true).finished.size).toBe(0);
  });
});
