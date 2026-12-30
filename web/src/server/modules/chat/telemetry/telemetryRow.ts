import "server-only";
import type { AiCall } from "@/server/ai/callObserver";
import { MODEL_PRICES } from "@/server/ai/constants/prices.constants";
import { ProviderError } from "@/server/ai/errors";
import type { AnswerTelemetry, AnswerTelemetryCall } from "../interfaces/telemetry.interface";
import type { RagChunk } from "../rag/types";
import type { AnswerTrace } from "./trace";

const TOKENS_PER_PRICE = 1_000_000;

/** Steps that search, in the bilingual pipeline and in the older one. */
const SEARCH_STEPS = ["bilingualSearch", "rewriteFollowUp", "embedQuestion", "search", "mergeRrf"];

function sumTimings(timings: AnswerTrace["timings"], names: string[]): number | null {
  const ran = names.flatMap((name) => timings[name] ?? []);
  return ran.length === 0 ? null : ran.reduce((sum, ms) => sum + ms, 0);
}

function costOf({ model, inputTokens, outputTokens }: AiCall): number | null {
  const price = MODEL_PRICES[model];
  if (!price || inputTokens === undefined || outputTokens === undefined) return null;
  return (inputTokens * price.input + outputTokens * price.output) / TOKENS_PER_PRICE;
}

export function toCallRows(calls: readonly AiCall[], now: number): AnswerTelemetryCall[] {
  return calls.map((call) => ({
    operation: call.operation,
    model: call.model,
    status: call.status,
    duration_ms: call.durationMs ?? Math.round(now - call.startedAt),
    input_tokens: call.inputTokens ?? null,
    output_tokens: call.outputTokens ?? null,
    cost_usd: costOf(call),
  }));
}

/** Passages whose document is known. Search always gives it; the type allows a passage without one. */
function identified(chunks: readonly RagChunk[]) {
  return chunks.flatMap(({ chunkId, documentId, score }) =>
    documentId === undefined ? [] : [{ chunkId, documentId, score }],
  );
}

/**
 * The scores behind the order of the used passages, or null when the reranker did not decide it.
 * The rerank step sorts by score, so the best scores belong to the used passages in order.
 */
function rerankScores(calls: readonly AiCall[], used: number): number[] | null {
  const scores = calls.findLast(
    ({ operation, status }) => operation === "rerank" && status === "ok",
  )?.rankScores;
  if (!scores || scores.length < used) return null;
  return scores.toSorted((a, b) => b - a).slice(0, used);
}

function errorKind(error: unknown): NonNullable<AnswerTelemetry["error_kind"]> {
  if (!(error instanceof ProviderError)) return "internal";
  return error.kind === "timeout" ? "timeout" : "provider";
}

interface Turn {
  requestId: string;
  pipelineVersion: string;
  promptVersion: string;
  totalMs: number;
  cancelled: boolean;
  /** Set when the question got no reply. */
  failure?: { error: unknown };
}

/** Picks the numbers out of a trace. Everything it does not name here is left behind. */
export function toTelemetryRow(trace: AnswerTrace, turn: Turn): AnswerTelemetry {
  const ctx = trace.context;
  const candidates = identified(trace.candidates);
  // Before the rerank step has finished, the context still holds every candidate.
  const used = identified(trace.timings.rerank === undefined ? [] : (ctx?.chunks ?? []));
  const matches = ctx?.vectorMatches ?? [];
  const failed = turn.failure !== undefined && !turn.cancelled;
  return {
    request_id: turn.requestId,
    pipeline_version: turn.pipelineVersion,
    prompt_version: turn.promptVersion,
    outcome: turn.cancelled ? "cancelled" : failed ? "failed" : (ctx?.outcome ?? "failed"),
    // Every step finished, so saving the answer is what failed.
    failed_step: turn.failure ? (trace.step ?? (turn.cancelled ? null : "save")) : null,
    error_kind: failed ? errorKind(turn.failure?.error) : null,
    retrieved_count: new Set(matches.map(({ chunkId }) => chunkId)).size,
    candidate_count: candidates.length,
    used_count: used.length,
    citation_count: ctx?.outcome === "answered" ? ctx.citations.length : 0,
    top_score: matches.length === 0 ? null : Math.max(...matches.map(({ score }) => score)),
    candidate_chunk_ids: candidates.map(({ chunkId }) => chunkId),
    candidate_document_ids: candidates.map(({ documentId }) => documentId),
    candidate_scores: candidates.map(({ score }) => score),
    used_chunk_ids: used.map(({ chunkId }) => chunkId),
    used_document_ids: used.map(({ documentId }) => documentId),
    used_scores: used.map(({ score }) => score),
    used_rerank_scores: used.length === 0 ? null : rerankScores(trace.calls, used.length),
    search_ms: sumTimings(trace.timings, SEARCH_STEPS),
    rerank_ms: trace.timings.rerank ?? null,
    answer_ms: trace.timings.generate ?? null,
    total_ms: Math.round(turn.totalMs),
  };
}
