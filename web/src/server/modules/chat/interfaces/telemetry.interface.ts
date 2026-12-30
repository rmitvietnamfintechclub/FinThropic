import "server-only";
import type { AiCallStatus, AiOperation } from "@/server/ai/callObserver";

/** One AI call as saved. */
export interface AnswerTelemetryCall {
  operation: AiOperation;
  model: string;
  status: AiCallStatus;
  duration_ms: number;
  input_tokens: number | null;
  output_tokens: number | null;
  cost_usd: number | null;
}

/**
 * How one question was answered, in ids, counts, scores and times (ADR 0046). The names are the
 * columns of `answer_telemetry`. Never add a field that can hold a question, an answer, a passage,
 * a document name, a person or an error message.
 */
export interface AnswerTelemetry {
  request_id: string;
  pipeline_version: string;
  prompt_version: string;
  outcome: "answered" | "not_available" | "failed" | "cancelled";
  failed_step: string | null;
  error_kind: "timeout" | "provider" | "internal" | null;
  retrieved_count: number;
  candidate_count: number;
  used_count: number;
  citation_count: number;
  top_score: number | null;
  candidate_chunk_ids: string[];
  candidate_document_ids: string[];
  candidate_scores: number[];
  used_chunk_ids: string[];
  used_document_ids: string[];
  used_scores: number[];
  used_rerank_scores: number[] | null;
  search_ms: number | null;
  rerank_ms: number | null;
  answer_ms: number | null;
  total_ms: number;
}

export interface TelemetryRepository {
  save(row: AnswerTelemetry, calls: AnswerTelemetryCall[]): Promise<void>;
}
