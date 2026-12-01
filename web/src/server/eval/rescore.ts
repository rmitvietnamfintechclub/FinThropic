import "server-only";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import { rescoreEvalPayload, type EvalMetricsReport, type RescorableQuestion } from "./metrics";

const rescorableQuestionSchema = z.looseObject({
  id: z.string(),
  answerable: z.boolean(),
  outcome: z.enum(["answered", "not_available"]),
  answer: z.string(),
  expectedAnswer: z.string().nullable(),
  expectedFacts: z.array(z.string()),
  firstHitRank: z.int().positive().nullable(),
  top1VectorSimilarity: z.number(),
  keywordResultCount: z.int().nonnegative(),
  retrievedChunks: z.array(z.looseObject({ chunkId: z.string(), matchesGold: z.boolean() })),
  citations: z.array(
    z.looseObject({ number: z.int(), chunkId: z.string(), matchesGold: z.boolean() }),
  ),
  manualCorrect: z.boolean().nullable().optional(),
  faithfulnessReview: z
    .looseObject({
      citedSentences: z.int().nonnegative(),
      supportedSentences: z.int().nonnegative().nullable(),
    })
    .optional(),
  scores: z.looseObject({
    answerCorrect: z.boolean().nullable(),
    citationValid: z.boolean(),
    citesGold: z.boolean(),
    fallbackCorrect: z.boolean().nullable(),
  }),
});

const evalResultDocumentSchema = z.looseObject({
  kind: z.literal("pipeline-eval"),
  metrics: z.looseObject({}),
  questions: z.array(rescorableQuestionSchema),
});

export type RescoredEvalDocument = z.infer<typeof evalResultDocumentSchema> & {
  metrics: EvalMetricsReport;
  questions: RescorableQuestion[];
};

/**
 * Read a saved eval result JSON file, recompute per-question scores and aggregate metrics
 * (honoring manually filled `manualCorrect` and `faithfulnessReview.supportedSentences`),
 * and write the updated JSON back to `outputPath ?? inputPath`.
 */
export function rescoreResultFile(inputPath: string, outputPath?: string): RescoredEvalDocument {
  const sourcePath = resolve(inputPath);
  const targetPath = resolve(outputPath ?? sourcePath);
  const parsed = evalResultDocumentSchema.safeParse(JSON.parse(readFileSync(sourcePath, "utf8")));
  if (!parsed.success) {
    throw new Error(
      `Invalid eval result file ${sourcePath}: ${parsed.error.issues[0]?.message ?? "bad JSON"}`,
    );
  }

  const updated = rescoreEvalPayload(parsed.data as RescoredEvalDocument);
  mkdirSync(dirname(targetPath), { recursive: true });
  writeFileSync(targetPath, `${JSON.stringify(updated, null, 2)}\n`);
  return updated;
}

function main(): number {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: "string" },
    },
  });
  if (positionals.length !== 1) {
    process.stderr.write("usage: bun run eval:rescore <result.json> [--out <path>]\n");
    return 2;
  }

  const updated = rescoreResultFile(positionals[0], values.out);
  const { correctAnswers, faithfulness } = updated.metrics;
  const pct = (value: number | null) => (value === null ? "n/a" : `${(value * 100).toFixed(1)}%`);
  process.stdout.write(
    `Rescored ${updated.questions.length} questions -> Correct answers: ${correctAnswers.correct}/${correctAnswers.evaluable} (${pct(correctAnswers.rate)}); Faithfulness: ${faithfulness.supportedSentences}/${faithfulness.totalCitedSentences} (${pct(faithfulness.score)})\n`,
  );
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
