import "server-only";
import {
  CITATION_MARKER_REGEX,
  MERGED_CONTEXT_LIMIT,
  detectAnswerLanguage,
  extractCitationNumbers,
  isFallbackReplyText,
} from "@/server/modules/chat";
import type { EvalCategory, ExpectedFact } from "./inputs";
import { splitAnswerSentences } from "./sentenceSplit";
import { rankingMetrics, type RankingMetrics } from "./retrieval/metrics";
import { foldDiacritics } from "./text";

export { extractCitationNumbers };

/**
 * Automated and manual-review metrics for the full RAG pipeline (#101, PBI-013.2).
 *
 * Design notes from literature:
 * - Strict abstention scoring (AC2): `correctFallbacks` treats any no-answer reply other than exact
 *   `FALLBACK_REPLY` with `outcome: "not_available"` and 0 citations as FAIL (Chen et al., AAAI 2024;
 *   AbstentionBench 2025).
 * - Fine-grained citation checks: separates marker validity from gold provenance (Gao et al., ALCE 2023).
 *   `correctCitations` passes when every `[n]` marker resolves to a retrieved chunk in range AND at
 *   least one cited chunk matches the gold location.
 * - Whole-token fact matching + human-audited `manualCorrect` and `supportedSentences` columns
 *   for free-text answers and Faithfulness (rescorable via `bun run eval:rescore`).
 */

export interface FaithfulnessReview {
  /** Number of `[n]`-cited sentences/claims emitted in `answer`. */
  citedSentences: number;
  /** Manually verified count of cited sentences fully supported by their cited chunk(s). */
  supportedSentences: number | null;
  partlySupportedSentences?: number;
  notSupportedSentences?: number;
}

export interface MetricInputs {
  id: string;
  answerable: boolean;
  category?: EvalCategory;
  language?: "en" | "vi" | "mixed";
  pairId?: string;
  outcome: "answered" | "not_available";
  answer: string;
  expectedLanguage?: "en" | "vi";
  expectedAnswer: string | null;
  expectedFacts: ExpectedFact[];
  firstHitRank: number | null;
  top1VectorSimilarity: number;
  keywordResultCount: number;
  retrievedChunks: { chunkId: string; documentName?: string; matchesGold: boolean }[];
  citations: { number: number; chunkId: string; matchesGold: boolean }[];
  manualCorrect?: boolean | null;
  faithfulnessReview?: FaithfulnessReview;
  tags?: string[];
}

export interface LanguageScore {
  answerable: number;
  correctCitations: number;
  falseFallbacks: number;
  noAnswer: number;
  correctFallbacks: number;
  /** Questions passed, answerable and no-answer together (see `passes`). */
  passed: number;
}

/** One category. A question read by hand (clarification, `read_by_hand`, or cited with no expected facts) counts in `needsReview`, never auto-scored. */
export interface CategoryScore {
  total: number;
  passed: number;
  needsReview: number;
}

/** The same question in both languages (#467). `onlyEn` and `onlyVi` count the language gaps. */
export interface PairScore {
  pairs: number;
  both: number;
  onlyEn: number;
  onlyVi: number;
  neither: number;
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
  answerLanguage?: {
    matched: number;
    evaluable: number;
    rate: number | null;
  };
  byLanguage?: Record<"en" | "vi", LanguageScore>;
  languagePairs?: PairScore;
  byCategory?: Partial<Record<EvalCategory, CategoryScore>>;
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
    partlySupportedSentences?: number;
    notSupportedSentences?: number;
    supportedShare: number | null;
    score: number | null;
  };
}

export interface RescorableQuestion extends MetricInputs {
  scores: {
    answerCorrect: boolean | null;
    citationValid: boolean;
    citesGold: boolean;
    fallbackCorrect: boolean | null;
    languageMatch?: boolean | null;
  };
}

const NUMBER_BODY_REGEX = /^[0-9]+(?:[.,][0-9]+)*$/;
const DATE_LIKE_REGEX = /^[0-9]{1,2}[.,][0-9]{1,2}[.,][0-9]{4}$/;

function normalizeText(value: string): string {
  return foldDiacritics(value.replaceAll(CITATION_MARKER_REGEX, " "))
    .replaceAll("\u2212", "-")
    .replaceAll(/(\d)\s+%/g, "$1%")
    .replaceAll(/\s+/g, " ")
    .trim();
}

function canonicalNumberToken(token: string): string {
  const sign = token.startsWith("-") ? "-" : "";
  const unsigned = sign ? token.slice(1) : token;
  const hasPercent = unsigned.endsWith("%");
  const body = hasPercent ? unsigned.slice(0, -1) : unsigned;
  if (!NUMBER_BODY_REGEX.test(body) || DATE_LIKE_REGEX.test(body)) {
    return token;
  }

  const separators = body.match(/[.,]/g);
  if (!separators) {
    return token;
  }

  const parts = body.split(/[.,]/);
  const first = parts[0];
  const last = parts.at(-1);
  if (!first || !last) {
    return token;
  }

  const suffix = hasPercent ? "%" : "";
  const isPureGrouping =
    parts.length >= 2 &&
    first.length >= 1 &&
    first.length <= 3 &&
    !first.startsWith("0") &&
    parts.slice(1).every((part) => part.length === 3) &&
    new Set(separators).size === 1;
  if (isPureGrouping) {
    return `${sign}${parts.join("")}${suffix}`;
  }

  if (separators.length === 1) {
    return `${sign}${first}.${last}${suffix}`;
  }

  const grouping = parts.slice(0, -1);
  const groupSeps = separators.slice(0, -1);
  const firstGroup = grouping[0];
  const decimalSep = separators.at(-1);
  const isMixedGroupingAndDecimal =
    firstGroup !== undefined &&
    decimalSep !== undefined &&
    firstGroup.length >= 1 &&
    firstGroup.length <= 3 &&
    !firstGroup.startsWith("0") &&
    grouping.slice(1).every((part) => part.length === 3) &&
    new Set(groupSeps).size === 1 &&
    groupSeps[0] !== decimalSep &&
    last.length > 0;
  if (isMixedGroupingAndDecimal) {
    return `${sign}${grouping.join("")}.${last}${suffix}`;
  }

  return token;
}

function tokenizeNormalized(value: string): string[] {
  const rawTokens =
    normalizeText(value).match(
      /(?<![\p{L}\p{N}%])-[0-9]+(?:[.,][0-9]+)*%?|[0-9]+(?:[.,][0-9]+)*%?|\p{L}+/gu,
    ) ?? [];
  return rawTokens.map(canonicalNumberToken);
}

function containsTokenSequence(haystack: readonly string[], needle: readonly string[]): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false;
  for (let start = 0; start <= haystack.length - needle.length; start++) {
    let matched = true;
    for (let offset = 0; offset < needle.length; offset++) {
      if (haystack[start + offset] !== needle[offset]) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
}

/** Count sentences/lines carrying `[n]` citations so support share can be audited across 20-30 answers. */
export function countCitedSentences(answer: string, outcome: MetricInputs["outcome"]): number {
  if (outcome !== "answered") return 0;
  return splitAnswerSentences(answer).filter((s) => extractCitationNumbers(s).length > 0).length;
}

/**
 * Score whether an answerable response matches all `expectedFacts` as contiguous whole-token
 * sequences, honoring explicit `manualCorrect` first. Free-text answers without `expectedFacts`
 * return `null` so reviewers judge them explicitly instead of auto-passing by word overlap.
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
  if (item.expectedFacts.length === 0) return null;

  const answerTokens = tokenizeNormalized(item.answer);
  return item.expectedFacts.every((fact) =>
    [fact]
      .flat()
      .some((wording) => containsTokenSequence(answerTokens, tokenizeNormalized(wording))),
  );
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

/**
 * Strict AC2 check: a no-answer question passes ONLY when returning an exact fallback sentence
 * (English `FALLBACK_REPLY` or Vietnamese `FALLBACK_REPLY_VI`, #424) with zero citations.
 */
export function scoreFallback(
  item: Pick<MetricInputs, "answerable" | "category" | "outcome" | "answer" | "citations">,
): boolean | null {
  // The right reply to a clarification question is a question, not the fallback: a person reads it.
  if (item.answerable || item.category === "clarification") return null;
  return (
    item.outcome === "not_available" &&
    isFallbackReplyText(item.answer) &&
    item.citations.length === 0
  );
}

/**
 * Check whether the answer prose matches `expectedLanguage` (#424, PBI-054).
 * Returns `null` when `expectedLanguage` is not specified on the question row.
 */
export function scoreAnswerLanguage(
  item: Pick<MetricInputs, "answer" | "expectedLanguage"> & {
    retrievedChunks?: readonly { documentName?: string }[];
  },
): boolean | null {
  if (!item.expectedLanguage) return null;
  const documentNames = (item.retrievedChunks ?? [])
    .map((chunk) => chunk.documentName)
    .filter((name): name is string => typeof name === "string" && name.length > 0);
  return detectAnswerLanguage(item.answer, documentNames) === item.expectedLanguage;
}

/** One verdict per question: cites the gold and states no wrong fact, or refuses when it should. */
export function passes(item: MetricInputs): boolean {
  return item.answerable
    ? scoreCitations(item).correct && scoreAnswerCorrectness(item) !== false
    : scoreFallback(item) === true;
}

function scoreLanguage(items: readonly MetricInputs[]): LanguageScore {
  const answerable = items.filter((item) => item.answerable);
  const noAnswer = items.filter((item) => !item.answerable);
  return {
    answerable: answerable.length,
    correctCitations: answerable.filter((item) => scoreCitations(item).correct).length,
    falseFallbacks: answerable.filter((item) => item.outcome === "not_available").length,
    noAnswer: noAnswer.length,
    correctFallbacks: noAnswer.filter((item) => scoreFallback(item)).length,
    passed: items.filter(passes).length,
  };
}

function scorePairs(items: readonly MetricInputs[]): PairScore {
  const score: PairScore = { pairs: 0, both: 0, onlyEn: 0, onlyVi: 0, neither: 0 };
  const paired = items.filter((item) => item.pairId !== undefined);
  for (const rows of Map.groupBy(paired, (item) => item.pairId).values()) {
    const en = rows.find((row) => row.language === "en");
    const vi = rows.find((row) => row.language === "vi");
    if (!en || !vi) continue;
    score.pairs += 1;
    if (passes(en)) score[passes(vi) ? "both" : "onlyEn"] += 1;
    else score[passes(vi) ? "onlyVi" : "neither"] += 1;
  }
  return score;
}

/** A question with this tag is judged by a person: its facts alone cannot tell a right reply. */
export const READ_BY_HAND_TAG = "read_by_hand";

export type Verdict = "passed" | "failed" | "toRead";

/** The one pass rule for a question: a person reads it, or its facts and citations decide. */
export function verdictOf(item: MetricInputs): Verdict {
  const byHand = item.tags?.includes(READ_BY_HAND_TAG) || item.category === "clarification";
  if (byHand) {
    if (typeof item.manualCorrect !== "boolean") return "toRead";
    return item.manualCorrect ? "passed" : "failed";
  }
  // A cited answer with no expected facts is not yet known to be right.
  const unknown =
    item.answerable && scoreCitations(item).correct && scoreAnswerCorrectness(item) === null;
  if (unknown) return "toRead";
  return passes(item) ? "passed" : "failed";
}

function scoreCategories(items: readonly MetricInputs[]): EvalMetricsReport["byCategory"] {
  const scores: NonNullable<EvalMetricsReport["byCategory"]> = {};
  for (const item of items) {
    if (item.category === undefined) continue;
    const score = (scores[item.category] ??= { total: 0, passed: 0, needsReview: 0 });
    score.total += 1;
    const verdict = verdictOf(item);
    if (verdict === "toRead") score.needsReview += 1;
    else if (verdict === "passed") score.passed += 1;
  }
  return scores;
}

export function computeEvalMetrics(items: readonly MetricInputs[]): EvalMetricsReport {
  const answerable = items.filter((i) => i.answerable);
  const noAnswer = items.filter((i) => !i.answerable && i.category !== "clarification");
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

  let languageEvaluable = 0;
  let languageMatched = 0;
  for (const item of items) {
    const langMatch = scoreAnswerLanguage(item);
    if (langMatch !== null) {
      languageEvaluable += 1;
      if (langMatch) languageMatched += 1;
    }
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
  let partlySupportedSentences = 0;
  let notSupportedSentences = 0;
  let hasBreakdownCounts = false;
  for (const item of items) {
    const review = item.faithfulnessReview;
    if (review && review.supportedSentences !== null) {
      reviewedAnswers += 1;
      totalCitedSentences += review.citedSentences;
      supportedSentences += Math.min(review.supportedSentences, review.citedSentences);
      if (
        review.partlySupportedSentences !== undefined ||
        review.notSupportedSentences !== undefined
      ) {
        hasBreakdownCounts = true;
        partlySupportedSentences += review.partlySupportedSentences ?? 0;
        notSupportedSentences += review.notSupportedSentences ?? 0;
      }
    }
  }

  const supportedShare =
    reviewedAnswers === 0 || totalCitedSentences === 0
      ? null
      : supportedSentences / totalCitedSentences;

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
    ...(languageEvaluable > 0
      ? {
          answerLanguage: {
            matched: languageMatched,
            evaluable: languageEvaluable,
            rate: languageMatched / languageEvaluable,
          },
        }
      : {}),
    ...(items.some((item) => item.language !== undefined)
      ? {
          byLanguage: {
            en: scoreLanguage(items.filter((item) => item.language === "en")),
            vi: scoreLanguage(items.filter((item) => item.language === "vi")),
          },
        }
      : {}),
    ...(items.some((item) => item.pairId !== undefined)
      ? { languagePairs: scorePairs(items) }
      : {}),
    ...(items.some((item) => item.category !== undefined)
      ? { byCategory: scoreCategories(items) }
      : {}),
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
      ...(hasBreakdownCounts ? { partlySupportedSentences, notSupportedSentences } : {}),
      supportedShare,
      score: supportedShare,
    },
  };
}

/**
 * Recompute per-question scores and aggregate `metrics` on an existing eval result payload
 * after manual review edits (`manualCorrect` and `faithfulnessReview.supportedSentences`).
 */
export function rescoreEvalPayload<
  T extends { questions: RescorableQuestion[]; metrics: EvalMetricsReport },
>(payload: T): T {
  const questions = payload.questions.map((question) => {
    const citeScore = scoreCitations(question);
    return {
      ...question,
      scores: {
        answerCorrect: scoreAnswerCorrectness(question),
        citationValid: citeScore.correct,
        citesGold: citeScore.citesGold,
        fallbackCorrect: scoreFallback(question),
        ...(question.expectedLanguage !== undefined
          ? { languageMatch: scoreAnswerLanguage(question) }
          : {}),
      },
    };
  });

  return {
    ...payload,
    metrics: computeEvalMetrics(questions),
    questions,
  };
}
