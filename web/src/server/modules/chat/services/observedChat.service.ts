import "server-only";
import { observeAiCalls } from "@/server/ai/callObserver";
import { logger } from "@/server/utils/logger";
import type { ChatAskInput, ChatAskResult, ChatService } from "../interfaces/chat.interface";
import type { TelemetryRepository } from "../interfaces/telemetry.interface";
import { newTrace, runWithTrace } from "../telemetry/trace";
import { toCallRows, toTelemetryRow } from "../telemetry/telemetryRow";

export interface TelemetryDeps {
  /** Read on every question, so the switch needs no code change. */
  isEnabled: () => boolean;
  repository: TelemetryRepository;
  /** Runs a task after the reply is sent, so saving never makes a member wait. */
  afterReply: (task: () => Promise<void>) => void;
  /** Which search and which deployed code answered. */
  pipelineVersion: () => string;
  promptVersion: string;
}

/**
 * The chat service with telemetry around it (ADR 0046). The answer, the error and the stream are the
 * inner service's own. Telemetry that fails is logged and forgotten: it never costs a member an answer.
 */
export class ObservedChatService implements ChatService {
  constructor(
    private readonly inner: Required<ChatService>,
    private readonly deps: TelemetryDeps,
  ) {}

  ask(input: ChatAskInput): Promise<ChatAskResult> {
    return this.observe(input, () => this.inner.ask(input));
  }

  askStream(
    input: ChatAskInput,
    callbacks: { onDelta: (text: string) => void; signal?: AbortSignal },
  ): Promise<ChatAskResult> {
    return this.observe(
      input,
      () => this.inner.askStream(input, callbacks),
      () => callbacks.signal?.aborted ?? false,
    );
  }

  private async observe(
    { requestId }: ChatAskInput,
    answer: () => Promise<ChatAskResult>,
    isCancelled: () => boolean = () => false,
  ): Promise<ChatAskResult> {
    if (!this.deps.isEnabled()) return answer();

    const trace = newTrace();
    const started = performance.now();
    const save = (failure?: { error: unknown }) => {
      try {
        // Refused before the pipeline (not the caller's conversation): nothing to measure.
        if (Object.keys(trace.timings).length === 0) return;
        const now = performance.now();
        const row = toTelemetryRow(trace, {
          requestId,
          pipelineVersion: this.deps.pipelineVersion(),
          promptVersion: this.deps.promptVersion,
          totalMs: now - started,
          cancelled: failure !== undefined && isCancelled(),
          failure,
        });
        const calls = toCallRows(trace.calls, now);
        this.deps.afterReply(async () => {
          try {
            await this.deps.repository.save(row, calls);
          } catch (error) {
            this.logFailure(requestId, error);
          }
        });
      } catch (error) {
        this.logFailure(requestId, error);
      }
    };

    try {
      const result = await runWithTrace(trace, () => observeAiCalls(trace.calls, answer));
      save();
      return result;
    } catch (error) {
      save({ error });
      throw error;
    }
  }

  /** The class name only: a database message can repeat the values it refused. */
  private logFailure(requestId: string, error: unknown) {
    logger.warn("chat.telemetry_not_saved", {
      requestId,
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
  }
}
