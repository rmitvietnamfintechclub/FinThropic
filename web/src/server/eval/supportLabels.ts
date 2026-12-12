import "server-only";
import { z } from "zod";

export const supportLabelSchema = z.enum(["supported", "partly_supported", "not_supported"]);
export type SupportLabel = z.infer<typeof supportLabelSchema>;

export type JudgeVerdict = "supported" | "not_supported";

export const supportLabelRowSchema = z.object({
  questionId: z.string().min(1),
  sentenceIndex: z.int().nonnegative(),
  language: z.enum(["en", "vi", "mixed"]).optional(),
  sentence: z.string().min(1),
  citationNumbers: z.array(z.int().positive()).min(1),
  chunkIds: z.array(z.string().min(1)).min(1),
  label: supportLabelSchema,
  notes: z.string().optional(),
});

export type SupportLabelRow = z.infer<typeof supportLabelRowSchema>;

export interface SupportSummary {
  reviewedAnswers: number;
  totalCitedSentences: number;
  supportedSentences: number;
  partlySupportedSentences: number;
  notSupportedSentences: number;
  supportedShare: number | null;
  lenientSupportedShare: number | null;
  unsupportedRate: number | null;
}

export interface JudgeAgreementSummary {
  pairedCount: number;
  strictAgreementCount: number;
  strictAgreementRate: number | null;
  cohensKappa: number | null;
  lenientAgreementCount: number;
  lenientAgreementRate: number | null;
  confusionMatrix: {
    /** Human not fully supported & judge flagged not_supported */
    tp: number;
    /** Human supported & judge flagged not_supported */
    fp: number;
    /** Human supported & judge approved supported */
    tn: number;
    /** Human not fully supported & judge approved supported */
    fn: number;
  };
  errorCatchRecall: number | null;
  errorFlagPrecision: number | null;
  byHumanLabel: Record<
    SupportLabel,
    { count: number; judgeSupported: number; judgeNotSupported: number }
  >;
}

/** Parse a `support-labels.jsonl` file and reject malformed lines or duplicate `(questionId, sentenceIndex)`. */
export function parseSupportLabels(
  content: string,
  sourceLabel = "support-labels.jsonl",
): SupportLabelRow[] {
  const rows: SupportLabelRow[] = [];
  const seenKeys = new Set<string>();
  const lines = content.split(/\r?\n/);

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx].trim();
    if (!line) continue;
    let raw: unknown;
    try {
      raw = JSON.parse(line);
    } catch (error) {
      throw new Error(
        `Invalid JSON on ${sourceLabel}:${idx + 1}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    const parsed = supportLabelRowSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(
        `Invalid support label row on ${sourceLabel}:${idx + 1}: ${parsed.error.issues[0]?.message ?? "schema error"}`,
      );
    }
    const key = `${parsed.data.questionId}#${parsed.data.sentenceIndex}`;
    if (seenKeys.has(key)) {
      throw new Error(`Duplicate label entry for ${key} on ${sourceLabel}:${idx + 1}`);
    }
    seenKeys.add(key);
    rows.push(parsed.data);
  }

  return rows;
}

/** Aggregate strict and lenient support rates from hand-labelled sentence rows. */
export function summarizeSupportLabels(rows: readonly SupportLabelRow[]): SupportSummary {
  const answers = new Set<string>();
  let supported = 0;
  let partlySupported = 0;
  let notSupported = 0;

  for (const row of rows) {
    answers.add(row.questionId);
    if (row.label === "supported") supported += 1;
    else if (row.label === "partly_supported") partlySupported += 1;
    else notSupported += 1;
  }

  const total = rows.length;
  return {
    reviewedAnswers: answers.size,
    totalCitedSentences: total,
    supportedSentences: supported,
    partlySupportedSentences: partlySupported,
    notSupportedSentences: notSupported,
    supportedShare: total === 0 ? null : supported / total,
    lenientSupportedShare: total === 0 ? null : (supported + partlySupported) / total,
    unsupportedRate: total === 0 ? null : (partlySupported + notSupported) / total,
  };
}

/** Measure strict and lenient agreement plus Cohen's kappa between hand labels and judge verdicts. */
export function computeJudgeAgreement(
  humanLabels: readonly SupportLabelRow[],
  judgeResults: readonly { questionId: string; sentenceIndex: number; verdict: JudgeVerdict }[],
): JudgeAgreementSummary {
  const judgeByKey = new Map<string, JudgeVerdict>(
    judgeResults.map((r) => [`${r.questionId}#${r.sentenceIndex}`, r.verdict]),
  );

  let pairedCount = 0;
  let strictAgreementCount = 0;
  let lenientAgreementCount = 0;
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;

  const byHumanLabel: JudgeAgreementSummary["byHumanLabel"] = {
    supported: { count: 0, judgeSupported: 0, judgeNotSupported: 0 },
    partly_supported: { count: 0, judgeSupported: 0, judgeNotSupported: 0 },
    not_supported: { count: 0, judgeSupported: 0, judgeNotSupported: 0 },
  };

  for (const row of humanLabels) {
    const verdict = judgeByKey.get(`${row.questionId}#${row.sentenceIndex}`);
    if (verdict === undefined) continue;
    pairedCount += 1;

    byHumanLabel[row.label].count += 1;
    if (verdict === "supported") {
      byHumanLabel[row.label].judgeSupported += 1;
    } else {
      byHumanLabel[row.label].judgeNotSupported += 1;
    }

    const humanStrictSupported = row.label === "supported";
    const humanLenientSupported = row.label !== "not_supported";
    const judgeSupported = verdict === "supported";

    if (humanStrictSupported === judgeSupported) strictAgreementCount += 1;
    if (humanLenientSupported === judgeSupported) lenientAgreementCount += 1;

    if (!humanStrictSupported && !judgeSupported) tp += 1;
    else if (humanStrictSupported && !judgeSupported) fp += 1;
    else if (humanStrictSupported && judgeSupported) tn += 1;
    else fn += 1;
  }

  let cohensKappa: number | null = null;
  if (pairedCount > 0) {
    const po = strictAgreementCount / pairedCount;
    const pHumanSup = (tn + fp) / pairedCount;
    const pJudgeSup = (tn + fn) / pairedCount;
    const pHumanNot = (tp + fn) / pairedCount;
    const pJudgeNot = (tp + fp) / pairedCount;
    const pe = pHumanSup * pJudgeSup + pHumanNot * pJudgeNot;
    cohensKappa = pe === 1 ? (po === 1 ? 1 : 0) : (po - pe) / (1 - pe);
  }

  return {
    pairedCount,
    strictAgreementCount,
    strictAgreementRate: pairedCount === 0 ? null : strictAgreementCount / pairedCount,
    cohensKappa,
    lenientAgreementCount,
    lenientAgreementRate: pairedCount === 0 ? null : lenientAgreementCount / pairedCount,
    confusionMatrix: { tp, fp, tn, fn },
    errorCatchRecall: tp + fn === 0 ? null : tp / (tp + fn),
    errorFlagPrecision: tp + fp === 0 ? null : tp / (tp + fp),
    byHumanLabel,
  };
}
