import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import type { AiModelId } from "./constants/gateway.constants";

export type AiOperation = "embed" | "rewrite" | "rerank" | "answer";
export type AiCallStatus = "ok" | "timeout" | "failed" | "cancelled" | "unfinished";

/** What one AI call cost. Numbers and names only: never a prompt, an answer or an error message. */
export interface AiCall {
  operation: AiOperation;
  model: AiModelId;
  status: AiCallStatus;
  startedAt: number;
  durationMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  /** Rerank only: the scores the caller received, best first. */
  rankScores?: number[];
}

interface Usage {
  inputTokens?: number;
  outputTokens?: number;
}

const observed = new AsyncLocalStorage<AiCall[]>();

/** Runs `task` and adds every AI call it makes to `calls`, in the order they start. */
export function observeAiCalls<T>(calls: AiCall[], task: () => Promise<T>): Promise<T> {
  return observed.run(calls, task);
}

/** Marks the start of a call. Outside `observeAiCalls` it records nothing. */
export function startAiCall(operation: AiOperation, model: AiModelId) {
  const call: AiCall = { operation, model, status: "unfinished", startedAt: performance.now() };
  observed.getStore()?.push(call);
  return {
    /** Kept even when the call fails afterwards: the tokens are paid for. */
    usage(usage: Usage) {
      call.inputTokens = usage.inputTokens;
      call.outputTokens = usage.outputTokens;
    },
    rankScores(scores: number[]) {
      call.rankScores = scores;
    },
    end(status: Exclude<AiCallStatus, "unfinished">) {
      call.status = status;
      call.durationMs = Math.round(performance.now() - call.startedAt);
    },
  };
}
