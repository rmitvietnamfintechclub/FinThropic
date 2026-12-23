import "server-only";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import { MERGED_CONTEXT_LIMIT } from "@/server/modules/chat";
import { bestCutoff, rankingMetrics, spread } from "./retrieval/metrics";

const REPO_ROOT = resolve(import.meta.dirname, "../../../..");
const DEFAULT_BASELINE_OUT = resolve(REPO_ROOT, "eval/baseline.json");

const rateCountSchema = z.object({
  correct: z.int().nonnegative(),
  rate: z.number().nullable(),
});

const count = z.int().nonnegative();
const languageScoreSchema = z.object({
  answerable: count,
  correctCitations: count,
  falseFallbacks: count,
  noAnswer: count,
  correctFallbacks: count,
  passed: count,
});

export const evalMetricsSchema = z.object({
  correctAnswers: rateCountSchema.extend({ evaluable: z.int().nonnegative() }),
  correctCitations: z.object({
    correct: z.int().nonnegative(),
    answerable: z.int().nonnegative(),
    rate: z.number(),
    validMarkerRate: z.number().optional(),
    goldCitedRate: z.number().optional(),
  }),
  correctFallbacks: rateCountSchema.extend({
    noAnswerCount: z.int().nonnegative(),
    falseFallbackCount: z.int().nonnegative().optional(),
  }),
  answerLanguage: z
    .object({
      matched: z.int().nonnegative(),
      evaluable: z.int().nonnegative(),
      rate: z.number().nullable(),
    })
    .optional(),
  byLanguage: z.object({ en: languageScoreSchema, vi: languageScoreSchema }).optional(),
  languagePairs: z
    .object({ pairs: count, both: count, onlyEn: count, onlyVi: count, neither: count })
    .optional(),
  ranking: z.object({
    answerableCount: z.int().nonnegative(),
    recallAt: z.record(z.string(), z.number()),
    mrr: z.number(),
  }),
  keywordZeroResultRate: z.object({
    zeroCount: z.int().nonnegative(),
    total: z.int().nonnegative(),
    rate: z.number(),
    answerableZeroRate: z.number().optional(),
    noAnswerZeroRate: z.number().optional(),
  }),
  faithfulness: z
    .object({
      reviewedAnswers: z.int().nonnegative(),
      totalCitedSentences: z.int().nonnegative(),
      supportedSentences: z.int().nonnegative(),
      partlySupportedSentences: z.int().nonnegative().optional(),
      notSupportedSentences: z.int().nonnegative().optional(),
      supportedShare: z.number().nullable().optional(),
      score: z.number().nullable(),
    })
    .optional(),
});

const spreadSchema = z.object({
  count: z.int().nonnegative(),
  min: z.number(),
  median: z.number(),
  max: z.number(),
});

const cutoffSchema = z.object({
  value: z.number(),
  misclassified: z.int().nonnegative(),
  answerableBelow: z.int().nonnegative(),
  noAnswerAtOrAbove: z.int().nonnegative(),
});

const languageBucketSchema = z.object({
  count: z.int().nonnegative(),
  correctCitations: z.int().nonnegative(),
  citationRate: z.number(),
  recallAt: z.record(z.string(), z.number()),
  mrr: z.number(),
  keywordZeroCount: z.int().nonnegative(),
});

const latencyMsSchema = z.object({
  min: z.int().nonnegative(),
  median: z.int().nonnegative(),
  p95: z.int().nonnegative(),
  max: z.int().nonnegative(),
});

/**
 * Aggregate-only baseline schema committed to `eval/baseline.json` (#120).
 * Strict object rejects `questions`, `inputs`, and any per-question or document-name fields.
 */
export const evalBaselineFileSchema = z.strictObject({
  kind: z.literal("pipeline-eval-baseline"),
  commit: z.string().min(1),
  dirty: z.boolean(),
  createdAt: z.string(),
  mode: z.string(),
  /** Older files were all measured on the hybrid search. */
  search: z.enum(["bilingual", "hybrid"]).default("hybrid"),
  promptVersion: z.string(),
  models: z.object({
    embedding: z.string(),
    chat: z.string(),
  }),
  embeddings: z.object({
    fromCache: z.int().nonnegative(),
    embedded: z.int().nonnegative(),
  }),
  chunkCount: z.int().nonnegative(),
  questionCount: z.int().nonnegative(),
  answerableCount: z.int().nonnegative(),
  noAnswerCount: z.int().nonnegative(),
  top1: z.object({
    answerable: spreadSchema.nullable(),
    noAnswer: spreadSchema.nullable(),
    bestCutoff: cutoffSchema.nullable(),
  }),
  metrics: evalMetricsSchema,
  languageBreakdown: z.object({
    en: languageBucketSchema,
    viWithDiacritics: languageBucketSchema,
    viWithoutDiacritics: languageBucketSchema,
  }),
  latencyMs: latencyMsSchema.nullable(),
});

export type EvalBaselineFile = z.infer<typeof evalBaselineFileSchema>;
export type LanguageBucketStats = z.infer<typeof languageBucketSchema>;

const baselineQuestionInputSchema = z.object({
  answerable: z.boolean(),
  language: z.enum(["en", "vi", "mixed"]).optional(),
  typedWithoutDiacritics: z.boolean().optional(),
  firstHitRank: z.int().positive().nullable(),
  top1VectorSimilarity: z.number(),
  keywordResultCount: z.int().nonnegative(),
  scores: z.object({
    citationValid: z.boolean(),
  }),
  timings: z.record(z.string(), z.number().nonnegative()),
});

const baselineInputSchema = z.object({
  kind: z.literal("pipeline-eval"),
  commit: z.string().min(1),
  dirty: z.boolean(),
  createdAt: z.string(),
  mode: z.string(),
  /** Older files were all measured on the hybrid search. */
  search: z.enum(["bilingual", "hybrid"]).default("hybrid"),
  promptVersion: z.string(),
  models: z.object({
    embedding: z.string(),
    chat: z.string(),
  }),
  embeddings: z.object({
    fromCache: z.int().nonnegative(),
    embedded: z.int().nonnegative(),
  }),
  chunkCount: z.int().nonnegative(),
  questionCount: z.int().nonnegative(),
  answerableCount: z.int().nonnegative(),
  noAnswerCount: z.int().nonnegative(),
  metrics: evalMetricsSchema,
  questions: z.array(baselineQuestionInputSchema),
});

type BaselineQuestionInput = z.infer<typeof baselineQuestionInputSchema>;

function summarizeLanguageBucket(items: readonly BaselineQuestionInput[]): LanguageBucketStats {
  const count = items.length;
  const correctCitations = items.filter((item) => item.scores.citationValid).length;
  const ranking = rankingMetrics(
    items.map((item) => ({
      answerable: true,
      firstHitRank: item.firstHitRank,
      top1Similarity: item.top1VectorSimilarity,
    })),
    [1, 5, MERGED_CONTEXT_LIMIT],
  );
  const keywordZeroCount = items.filter((item) => item.keywordResultCount === 0).length;
  return {
    count,
    correctCitations,
    citationRate: count === 0 ? 0 : correctCitations / count,
    recallAt: ranking.recallAt,
    mrr: ranking.mrr,
    keywordZeroCount,
  };
}

function summarizeLatencyMs(
  questions: readonly BaselineQuestionInput[],
): EvalBaselineFile["latencyMs"] {
  if (questions.length === 0) return null;
  const totals = questions.map((question) =>
    Object.values(question.timings).reduce((sum, ms) => sum + ms, 0),
  );
  const stats = spread(totals);
  if (!stats) return null;
  const sorted = [...totals].sort((a, b) => a - b);
  const p95Index = Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1);
  return {
    min: Math.round(stats.min),
    median: Math.round(stats.median),
    p95: Math.round(sorted[p95Index]),
    max: Math.round(stats.max),
  };
}

/**
 * Derive an aggregate-only `pipeline-eval-baseline` summary from a full `pipeline-eval`
 * results payload, stripping `inputs`, `questions`, and any document or question text.
 */
export function buildBaseline(rawResult: unknown): EvalBaselineFile {
  const parsed = baselineInputSchema.safeParse(rawResult);
  if (!parsed.success) {
    throw new Error(
      `Invalid pipeline-eval results input: ${parsed.error.issues[0]?.message ?? "bad JSON"}`,
    );
  }
  const run = parsed.data;
  if (run.questions.length !== run.questionCount) {
    throw new Error(
      `Question count mismatch: questionCount=${run.questionCount} but questions has ${run.questions.length} entries`,
    );
  }

  const answerable = run.questions.filter((question) => question.answerable);
  const noAnswer = run.questions.filter((question) => !question.answerable);
  const answerableTop1 = answerable.map((question) => question.top1VectorSimilarity);
  const noAnswerTop1 = noAnswer.map((question) => question.top1VectorSimilarity);

  const baseline: EvalBaselineFile = {
    kind: "pipeline-eval-baseline",
    commit: run.commit,
    dirty: run.dirty,
    createdAt: run.createdAt,
    mode: run.mode,
    search: run.search,
    promptVersion: run.promptVersion,
    models: {
      embedding: run.models.embedding,
      chat: run.models.chat,
    },
    embeddings: {
      fromCache: run.embeddings.fromCache,
      embedded: run.embeddings.embedded,
    },
    chunkCount: run.chunkCount,
    questionCount: run.questionCount,
    answerableCount: run.answerableCount,
    noAnswerCount: run.noAnswerCount,
    top1: {
      answerable: spread(answerableTop1),
      noAnswer: spread(noAnswerTop1),
      bestCutoff: bestCutoff(answerableTop1, noAnswerTop1),
    },
    metrics: run.metrics,
    languageBreakdown: {
      en: summarizeLanguageBucket(answerable.filter((question) => question.language === "en")),
      viWithDiacritics: summarizeLanguageBucket(
        answerable.filter(
          (question) => question.language === "vi" && question.typedWithoutDiacritics !== true,
        ),
      ),
      viWithoutDiacritics: summarizeLanguageBucket(
        answerable.filter(
          (question) => question.language === "vi" && question.typedWithoutDiacritics === true,
        ),
      ),
    },
    latencyMs: summarizeLatencyMs(run.questions),
  };

  return evalBaselineFileSchema.parse(baseline);
}

/** Read a `pipeline-eval` JSON file, derive the aggregate baseline, and write it to `outPath`. */
export function writeBaselineFile(
  inputPath: string,
  outPath: string,
  options: { allowDirty?: boolean } = {},
): EvalBaselineFile {
  const raw = JSON.parse(readFileSync(inputPath, "utf8")) as unknown;
  const baseline = buildBaseline(raw);
  if (baseline.dirty && !options.allowDirty) {
    throw new Error(
      `Refusing to write baseline from dirty result file ${inputPath}. Pass --allow-dirty to override.`,
    );
  }
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(baseline, null, 2)}\n`);
  return baseline;
}

function formatBaselineSummary(baseline: EvalBaselineFile, outPath: string): string {
  const pct = (value: number | null) => (value === null ? "n/a" : `${(value * 100).toFixed(1)}%`);
  const { metrics } = baseline;
  const recall1 = metrics.ranking.recallAt["@1"] ?? null;
  const recall5 = metrics.ranking.recallAt["@5"] ?? null;
  const recall6 = metrics.ranking.recallAt[`@${MERGED_CONTEXT_LIMIT}`] ?? null;
  return [
    `Baseline written: ${outPath}`,
    `Commit: ${baseline.commit.slice(0, 12)}${baseline.dirty ? " +dirty" : ""} (${baseline.mode}, ${baseline.models.embedding} + ${baseline.models.chat})`,
    `Corpus: ${baseline.chunkCount} chunks, ${baseline.questionCount} questions (${baseline.answerableCount} answerable, ${baseline.noAnswerCount} no-answer)`,
    `Recall@1 ${pct(recall1)} | Recall@5 ${pct(recall5)} | Recall@${MERGED_CONTEXT_LIMIT} ${pct(recall6)} | MRR ${metrics.ranking.mrr.toFixed(3)}`,
    `Citations ${metrics.correctCitations.correct}/${metrics.correctCitations.answerable} (${pct(metrics.correctCitations.rate)}) | Fallbacks ${metrics.correctFallbacks.correct}/${metrics.correctFallbacks.noAnswerCount} (${pct(metrics.correctFallbacks.rate)}) | KW zero ${metrics.keywordZeroResultRate.zeroCount}/${metrics.keywordZeroResultRate.total}`,
  ].join("\n");
}

function main(): number {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: "string", default: DEFAULT_BASELINE_OUT },
      "allow-dirty": { type: "boolean", default: false },
    },
  });
  if (positionals.length !== 1) {
    process.stderr.write(
      "usage: bun run eval:baseline <results-file> [--out ../eval/baseline.json] [--allow-dirty]\n",
    );
    return 2;
  }

  const inputPath = resolve(positionals[0]);
  const outPath = resolve(values.out);
  const baseline = writeBaselineFile(inputPath, outPath, { allowDirty: values["allow-dirty"] });
  process.stdout.write(`${formatBaselineSummary(baseline, outPath)}\n`);
  return 0;
}

if (import.meta.main) {
  try {
    process.exit(main());
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
}
