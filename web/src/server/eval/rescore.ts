import "server-only";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import { parseSupportLabels, type SupportLabelRow } from "./citationSupport";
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
      partlySupportedSentences: z.int().nonnegative().optional(),
      notSupportedSentences: z.int().nonnegative().optional(),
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

export type RescoredEvalDocument = Omit<
  z.infer<typeof evalResultDocumentSchema>,
  "metrics" | "questions"
> & {
  metrics: EvalMetricsReport;
  questions: RescorableQuestion[];
};

function applySupportLabels(
  questions: RescorableQuestion[],
  labels: readonly SupportLabelRow[],
): RescorableQuestion[] {
  const byQuestion = new Map<string, SupportLabelRow[]>();
  for (const row of labels) {
    const bucket = byQuestion.get(row.questionId);
    if (bucket) bucket.push(row);
    else byQuestion.set(row.questionId, [row]);
  }

  return questions.map((question) => {
    const qLabels = byQuestion.get(question.id);
    if (!qLabels || qLabels.length === 0) return question;
    const supported = qLabels.filter((r) => r.label === "supported").length;
    const partlySupported = qLabels.filter((r) => r.label === "partly_supported").length;
    const notSupported = qLabels.filter((r) => r.label === "not_supported").length;
    return {
      ...question,
      faithfulnessReview: {
        citedSentences: qLabels.length,
        supportedSentences: supported,
        partlySupportedSentences: partlySupported,
        notSupportedSentences: notSupported,
      },
    };
  });
}

/**
 * Read a saved eval result JSON file, recompute per-question scores and aggregate metrics
 * (honoring manually filled `manualCorrect`, `faithfulnessReview.supportedSentences`, and an
 * optional `support-labels.jsonl` file), and write the updated JSON back to `outputPath ?? inputPath`.
 */
export function rescoreResultFile(
  inputPath: string,
  outputPath?: string,
  options?: { supportLabelsPath?: string },
): RescoredEvalDocument {
  const sourcePath = resolve(inputPath);
  const targetPath = resolve(outputPath ?? sourcePath);
  const parsed = evalResultDocumentSchema.safeParse(JSON.parse(readFileSync(sourcePath, "utf8")));
  if (!parsed.success) {
    throw new Error(
      `Invalid eval result file ${sourcePath}: ${parsed.error.issues[0]?.message ?? "bad JSON"}`,
    );
  }

  const doc = parsed.data as unknown as RescoredEvalDocument;
  const loadedLabels = options?.supportLabelsPath
    ? parseSupportLabels(
        readFileSync(resolve(options.supportLabelsPath), "utf8"),
        options.supportLabelsPath,
      )
    : undefined;
  const withLabels: RescoredEvalDocument = loadedLabels
    ? { ...doc, questions: applySupportLabels(doc.questions, loadedLabels) }
    : doc;

  const updated = rescoreEvalPayload(withLabels);
  mkdirSync(dirname(targetPath), { recursive: true });
  writeFileSync(targetPath, `${JSON.stringify(updated, null, 2)}\n`);
  return updated;
}

function main(): number {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: "string" },
      "support-labels": { type: "string" },
    },
  });
  if (positionals.length !== 1) {
    process.stderr.write(
      "usage: bun run eval:rescore <result.json> [--out <path>] [--support-labels <labels.jsonl>]\n",
    );
    return 2;
  }

  const updated = rescoreResultFile(positionals[0], values.out, {
    supportLabelsPath: values["support-labels"],
  });
  const { correctAnswers, faithfulness } = updated.metrics;
  const share = faithfulness.supportedShare ?? faithfulness.score;
  const pct = (value: number | null) => (value === null ? "n/a" : `${(value * 100).toFixed(1)}%`);
  process.stdout.write(
    `Rescored ${updated.questions.length} questions -> Correct answers: ${correctAnswers.correct}/${correctAnswers.evaluable} (${pct(correctAnswers.rate)}); Supported share: ${faithfulness.supportedSentences}/${faithfulness.totalCitedSentences} (${pct(share)}, reviewed: ${faithfulness.reviewedAnswers})\n`,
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
