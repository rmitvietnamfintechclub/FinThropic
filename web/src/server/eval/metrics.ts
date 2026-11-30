import "server-only";
import { FALLBACK_REPLY, MERGED_CONTEXT_LIMIT } from "@/server/modules/chat";
import { rankingMetrics, type RankingMetrics } from "./retrieval/metrics";

/**
 * Automated and manual-review metrics for the full RAG pipeline (#101, PBI-013.2).
 *
 * Design notes from literature:
 * - Strict abstention scoring (AC2): `correctFallbacks` treats any no-answer reply other than exact
 *   `FALLBACK_REPLY` with `outcome: "not_available"` and 0 citations as FAIL (Chen et al., AAAI 2024;
 *   AbstentionBench 2025).
 * - Fine-grained citation checks: separates marker validity from gold provenance (Gao et al., ALCE 2023).
 * - Deterministic fact/numeric correctness + human-audited Faithfulness column (`supportedSentences`)
 *   to avoid LLM-as-a-Judge verbosity/style/family bias on small tuning sets.
 */

export interface FaithfulnessReview {
  /** Number of `[n]`-cited sentences/claims emitted in `answer`. */
  citedSentences: number;
  /** Manually verified count of cited sentences supported by their cited chunk (filled for 20-30 answers). */
  supportedSentences: number | null;
}

export interface MetricInputs {
  id: string;
  answerable: boolean;
  outcome: "answered" | "not_available";
  answer: string;
  expectedAnswer: string | null;
  expectedFacts: string[];
  firstHitRank: number | null;
  top1VectorSimilarity: number;
  keywordResultCount: number;
  retrievedChunks: { chunkId: string; matchesGold: boolean }[];
  citations: { number: number; chunkId: string; matchesGold: boolean }[];
  manualCorrect?: boolean | null;
  faithfulnessReview?: FaithfulnessReview;
}

export interface EvalMetricsReport {
  correctAnswers: { correct: number; evaluable: number; rate: number | null };
  correctCitations: {
    correct: number;
    answerable: number;
    rate: number;
    validMarkerRate: number;
    goldCitedRate: number;
  };
  correctFallbacks: {
    correct: number;
    noAnswerCount: number;
    rate: number | null;
    falseFallbackCount: number;
  };
  ranking: RankingMetrics;
  keywordZeroResultRate: {
    zeroCount: number;
    total: number;
    rate: number;
    answerableZeroRate: number;
    noAnswerZeroRate: number;
  };
  faithfulness: {
    reviewedAnswers: number;
    totalCitedSentences: number;
    supportedSentences: number;
    score: number | null;
  };
}

const EVAL_STOP_WORDS = new Set([
  "a",
  "an",
  "the",
  "is",
  "are",
  "was",
  "were",
  "be",
  "of",
  "to",
  "in",
  "on",
  "at",
  "for",
  "and",
  "or",
  "la",
  "cua",
  "va",
  "cac",
  "cho",
  "trong",
  "duoc",
]);

function normalizeText(value: string): string {
  return value
    .replaceAll(/\[\d+(?:\s*,\s*\d+)*\]/g, " ")
    .toLowerCase()
    .normalize("NFD")
    .replaceAll(/[\u0300-\u036f]/g, "")
    .replaceAll("đ", "d")
    .replaceAll(/(\d)[,.](?=\d{3}(?:\D|$))/g, "$1")
    .replaceAll(/\s+/g, " ")
    .trim();
}

function contentTokens(text: string): string[] {
  const tokens = normalizeText(text).match(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu) ?? [];
  return tokens.filter((t) => !EVAL_STOP_WORDS.has(t));
}

function isCodeOrNumericToken(token: string): boolean {
  return /\d/.test(token);
}

/** Extract all numeric citation markers (`[1]` and `[1, 2]`) appearing in generated prose. */
export function extractCitationNumbers(answer: string): number[] {
  return [...answer.matchAll(/\[(\d+(?:\s*,\s*\d+)*)\]/g)].flatMap((match) =>
    match[1]
      .split(",")
      .map((part) => Number(part.trim()))
      .filter((n) => Number.isInteger(n)),
  );
}

/** Count sentences/lines carrying `[n]` citations so Faithfulness can be audited manually across 20-30 answers. */
export function countCitedSentences(answer: string, outcome: MetricInputs["outcome"]): number {
  if (outcome !== "answered") return 0;
  const segments = answer
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return segments.filter((s) => /\[\d+(?:\s*,\s*\d+)*\]/.test(s)).length;
}

/**
 * Score whether an answerable response matches `expectedFacts` / `expectedAnswer`,
 * honoring explicit `manualCorrect` judgment first. Returns `null` if no expected reference is set.
 */
export function scoreAnswerCorrectness(
  item: Pick<
    MetricInputs,
    "answerable" | "outcome" | "answer" | "expectedAnswer" | "expectedFacts" | "manualCorrect"
  >,
): boolean | null {
  if (!item.answerable) return null;
  if (item.manualCorrect !== undefined && item.manualCorrect !== null) return item.manualCorrect;
  if (item.outcome !== "answered") return false;

  const normalizedAnswer = normalizeText(item.answer);
  if (item.expectedFacts.length > 0) {
    return item.expectedFacts.every((fact) => normalizedAnswer.includes(normalizeText(fact)));
  }

  if (item.expectedAnswer) {
    const answerTokenList = contentTokens(item.answer);
    const answerSet = new Set(answerTokenList);
    const expectedTokens = [...new Set(contentTokens(item.expectedAnswer))];
    if (expectedTokens.length === 0) return null;

    const critical = expectedTokens.filter(isCodeOrNumericToken);
    if (!critical.every((token) => answerSet.has(token))) return false;

    const matched = expectedTokens.filter((token) => answerSet.has(token)).length;
    return matched / expectedTokens.length >= 0.6;
  }

  return null;
}

/**
 * Validate `[n]` citations on an answerable response: every `[n]` must point to a retrieved
 * chunk in range AND at least one cited chunk must match the gold location.
 */
export function scoreCitations(
  item: Pick<MetricInputs, "answerable" | "outcome" | "answer" | "retrievedChunks" | "citations">,
): { correct: boolean; hasValidMarkers: boolean; citesGold: boolean } {
  if (!item.answerable || item.outcome !== "answered") {
    return { correct: false, hasValidMarkers: false, citesGold: false };
  }
  const numbers = extractCitationNumbers(item.answer);
  const hasValidMarkers =
    numbers.length > 0 && numbers.every((n) => n >= 1 && n <= item.retrievedChunks.length);
  const citesGold = item.citations.some((c) => c.matchesGold);
  return {
    correct: hasValidMarkers && citesGold,
    hasValidMarkers,
    citesGold,
  };
}

/** Strict AC2 check: a no-answer question passes ONLY when returning exact `FALLBACK_REPLY` with zero citations. */
export function scoreFallback(
  item: Pick<MetricInputs, "answerable" | "outcome" | "answer" | "citations">,
): boolean | null {
  if (item.answerable) return null;
  return (
    item.outcome === "not_available" &&
    item.answer === FALLBACK_REPLY &&
    item.citations.length === 0
  );
}

export function computeEvalMetrics(items: readonly MetricInputs[]): EvalMetricsReport {
  const answerable = items.filter((i) => i.answerable);
  const noAnswer = items.filter((i) => !i.answerable);
  const share = (num: number, den: number) => (den === 0 ? 0 : num / den);

  let evaluableAnswers = 0;
  let correctAnswers = 0;
  let validMarkerCount = 0;
  let goldCitedCount = 0;
  let correctCitationCount = 0;
  let falseFallbackCount = 0;

  for (const item of answerable) {
    if (item.outcome === "not_available") falseFallbackCount += 1;
    const ansScore = scoreAnswerCorrectness(item);
    if (ansScore !== null) {
      evaluableAnswers += 1;
      if (ansScore) correctAnswers += 1;
    }
    const citeScore = scoreCitations(item);
    if (citeScore.hasValidMarkers) validMarkerCount += 1;
    if (citeScore.citesGold) goldCitedCount += 1;
    if (citeScore.correct) correctCitationCount += 1;
  }

  let correctFallbackCount = 0;
  for (const item of noAnswer) {
    if (scoreFallback(item)) correctFallbackCount += 1;
  }

  const ranking = rankingMetrics(
    items.map((item) => ({
      answerable: item.answerable,
      firstHitRank: item.firstHitRank,
      top1Similarity: item.top1VectorSimilarity,
    })),
    [1, 5, MERGED_CONTEXT_LIMIT],
  );

  const zeroTotal = items.filter((i) => i.keywordResultCount === 0).length;
  const zeroAnswerable = answerable.filter((i) => i.keywordResultCount === 0).length;
  const zeroNoAnswer = noAnswer.filter((i) => i.keywordResultCount === 0).length;

  let reviewedAnswers = 0;
  let totalCitedSentences = 0;
  let supportedSentences = 0;
  for (const item of items) {
    const review = item.faithfulnessReview;
    if (review && review.supportedSentences !== null) {
      reviewedAnswers += 1;
      totalCitedSentences += review.citedSentences;
      supportedSentences += Math.min(review.supportedSentences, review.citedSentences);
    }
  }

  return {
    correctAnswers: {
      correct: correctAnswers,
      evaluable: evaluableAnswers,
      rate: evaluableAnswers === 0 ? null : correctAnswers / evaluableAnswers,
    },
    correctCitations: {
      correct: correctCitationCount,
      answerable: answerable.length,
      rate: share(correctCitationCount, answerable.length),
      validMarkerRate: share(validMarkerCount, answerable.length),
      goldCitedRate: share(goldCitedCount, answerable.length),
    },
    correctFallbacks: {
      correct: correctFallbackCount,
      noAnswerCount: noAnswer.length,
      rate: noAnswer.length === 0 ? null : correctFallbackCount / noAnswer.length,
      falseFallbackCount,
    },
    ranking,
    keywordZeroResultRate: {
      zeroCount: zeroTotal,
      total: items.length,
      rate: share(zeroTotal, items.length),
      answerableZeroRate: share(zeroAnswerable, answerable.length),
      noAnswerZeroRate: share(zeroNoAnswer, noAnswer.length),
    },
    faithfulness: {
      reviewedAnswers,
      totalCitedSentences,
      supportedSentences,
      score:
        reviewedAnswers === 0 || totalCitedSentences === 0
          ? null
          : supportedSentences / totalCitedSentences,
    },
  };
}
