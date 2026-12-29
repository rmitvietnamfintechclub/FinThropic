import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import type { AiCall } from "@/server/ai/callObserver";
import type { RagChunk, RagContext, RagStep } from "../rag/types";

/** What the pipeline did for one question, kept in memory until the numbers are taken from it. */
export interface AnswerTrace {
  calls: AiCall[];
  /** Step name to milliseconds, the step that failed included. */
  timings: Record<string, number>;
  /** The step running now, or the one that threw. */
  step?: string;
  /** The fused passages, before the reranker cuts them. */
  candidates: RagChunk[];
  /** The context after the last finished step. */
  context?: RagContext;
}

export const newTrace = (): AnswerTrace => ({ calls: [], timings: {}, candidates: [] });

const active = new AsyncLocalStorage<AnswerTrace>();

export function runWithTrace<T>(trace: AnswerTrace, task: () => Promise<T>): Promise<T> {
  return active.run(trace, task);
}

/**
 * The same steps, watched from outside: each gets the same input, and its result is passed on
 * untouched. Without an active trace (telemetry off) a step runs as if it was never wrapped.
 */
export function observeSteps(steps: RagStep[]): RagStep[] {
  return steps.map((step) => ({
    name: step.name,
    async run(ctx) {
      const trace = active.getStore();
      if (!trace) return step.run(ctx);
      trace.step = step.name;
      if (step.name === "rerank") trace.candidates = ctx.chunks;
      const started = performance.now();
      try {
        const next = await step.run(ctx);
        // The older search may search again inside a later step. The first candidates then no longer
        // belong to the passages in use, and the new ones are not visible from here.
        if (next.vectorMatches !== ctx.vectorMatches) trace.candidates = [];
        trace.context = next;
        trace.step = undefined;
        return next;
      } finally {
        trace.timings[step.name] = Math.round(performance.now() - started);
      }
    },
  }));
}
