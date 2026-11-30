import "server-only";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";

const REPO_ROOT = resolve(import.meta.dirname, "../../../..");
const DEFAULT_RESULTS_DIR = resolve(REPO_ROOT, "fixtures/private/eval/results");

/** 97.5th percentile standard normal critical value for two-sided 95% Wilson score interval. */
const Z_95 = 1.959963984540054;

export interface WilsonInterval {
  low: number;
  high: number;
}

/**
 * Wilson score 95% confidence interval for a binomial proportion (`successes / total`).
 * Preferable over Wald/CLT approximations on small sample sizes (`n = 20..40`, e.g., 16/20 -> ~58–92%;
 * Bowyer, Aitchison, & Ivanova, ICML 2025).
 */
export function wilsonInterval95(successes: number, total: number): WilsonInterval | null {
  if (!Number.isFinite(total) || !Number.isFinite(successes) || total <= 0) return null;
  const clamped = Math.max(0, Math.min(successes, total));
  const p = clamped / total;
  const z2 = Z_95 * Z_95;
  const denom = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denom;
  const margin = (Z_95 * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total))) / denom;
  return {
    low: clamped === 0 ? 0 : Math.max(0, center - margin),
    high: clamped === total ? 1 : Math.min(1, center + margin),
  };
}

const rateCountSchema = z.object({
  correct: z.int().nonnegative(),
  rate: z.number().nullable(),
});

export const evalResultFileSchema = z.object({
  kind: z.literal("pipeline-eval"),
  commit: z.string().min(1),
  dirty: z.boolean(),
  createdAt: z.string(),
  mode: z.string(),
  models: z.object({
    embedding: z.string(),
    chat: z.string(),
  }),
  chunkCount: z.int().nonnegative(),
  questionCount: z.int().nonnegative(),
  answerableCount: z.int().nonnegative(),
  noAnswerCount: z.int().nonnegative(),
  metrics: z.object({
    correctAnswers: rateCountSchema.extend({ evaluable: z.int().nonnegative() }),
    correctCitations: z.object({
      correct: z.int().nonnegative(),
      answerable: z.int().nonnegative(),
      rate: z.number(),
    }),
    correctFallbacks: rateCountSchema.extend({ noAnswerCount: z.int().nonnegative() }),
    ranking: z.object({
      answerableCount: z.int().nonnegative(),
      recallAt: z.record(z.string(), z.number()),
      mrr: z.number(),
    }),
    keywordZeroResultRate: z.object({
      zeroCount: z.int().nonnegative(),
      total: z.int().nonnegative(),
      rate: z.number(),
    }),
    faithfulness: z
      .object({
        reviewedAnswers: z.int().nonnegative(),
        totalCitedSentences: z.int().nonnegative(),
        supportedSentences: z.int().nonnegative(),
        score: z.number().nullable(),
      })
      .optional(),
  }),
  questions: z.array(
    z.object({
      id: z.string(),
      answerable: z.boolean(),
      firstHitRank: z.int().positive().nullable(),
      scores: z.object({
        answerCorrect: z.boolean().nullable(),
        citationValid: z.boolean(),
        fallbackCorrect: z.boolean().nullable(),
      }),
    }),
  ),
});

export type EvalResultFile = z.infer<typeof evalResultFileSchema>;

export interface MetricDeltaRow {
  label: string;
  base: number | null;
  candidate: number | null;
  delta: number | null;
  baseCi: WilsonInterval | null;
  candidateCi: WilsonInterval | null;
  lowerIsBetter?: boolean;
}

export interface RunComparison {
  baseCommit: string;
  candidateCommit: string;
  baseCreatedAt: string;
  candidateCreatedAt: string;
  baseMode: string;
  candidateMode: string;
  rows: MetricDeltaRow[];
  changes: {
    retrievalImproved: string[];
    retrievalRegressed: string[];
    answerImproved: string[];
    answerRegressed: string[];
    citationImproved: string[];
    citationRegressed: string[];
    fallbackImproved: string[];
    fallbackRegressed: string[];
  };
}

function isRegularFile(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isFile() === true;
}

function isDirectory(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;
}

function gitRevParse(ref: string): string | null {
  try {
    return execFileSync("git", ["rev-parse", "--verify", "--end-of-options", ref], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

function findMatchingResult(prefix: string, resultsDir: string): string | null {
  if (!prefix || !isDirectory(resultsDir)) return null;
  const exact = resolve(resultsDir, `${prefix}.json`);
  if (isRegularFile(exact)) return exact;
  const matches = readdirSync(resultsDir).filter(
    (name) =>
      name.endsWith(".json") && name.startsWith(prefix) && isRegularFile(resolve(resultsDir, name)),
  );
  if (matches.length === 1) return resolve(resultsDir, matches[0]);
  if (matches.length > 1) {
    throw new Error(`Ambiguous result prefix "${prefix}" in ${resultsDir}: ${matches.join(", ")}`);
  }
  return null;
}

/**
 * Resolve a run reference to a stored JSON file path: accepts a direct file path,
 * a commit id/prefix under `resultsDir`, or a git ref (`HEAD~1`, `HEAD`, branch name).
 */
export function resolveResultPath(
  ref: string,
  resultsDir: string = DEFAULT_RESULTS_DIR,
  resolveGitRef: (target: string) => string | null = gitRevParse,
): string {
  const trimmed = ref.trim();
  if (!trimmed) {
    throw new Error("Eval result reference cannot be empty");
  }

  const direct = resolve(trimmed);
  if (isRegularFile(direct)) return direct;

  const byRef = findMatchingResult(trimmed, resultsDir);
  if (byRef) return byRef;

  if (trimmed.length > 12) {
    const byShortRef = findMatchingResult(trimmed.slice(0, 12), resultsDir);
    if (byShortRef) return byShortRef;
  }

  const commit = resolveGitRef(trimmed);
  if (commit) {
    const byShort = findMatchingResult(commit.slice(0, 12), resultsDir);
    if (byShort) return byShort;
    const byFull = findMatchingResult(commit, resultsDir);
    if (byFull) return byFull;
  }

  throw new Error(
    `No eval result file found for "${trimmed}" (checked path and ${resultsDir}${commit ? `, resolved commit ${commit.slice(0, 12)}` : ""})`,
  );
}

export function loadResultFile(path: string): EvalResultFile {
  const parsed = evalResultFileSchema.safeParse(JSON.parse(readFileSync(path, "utf8")));
  if (!parsed.success) {
    throw new Error(
      `Invalid eval result file ${path}: ${parsed.error.issues[0]?.message ?? "bad JSON"}`,
    );
  }
  return parsed.data;
}

function isBetterRank(baseRank: number | null, candRank: number | null): number {
  if (baseRank === null && candRank !== null) return 1;
  if (baseRank !== null && candRank === null) return -1;
  if (baseRank !== null && candRank !== null) {
    if (candRank < baseRank) return 1;
    if (candRank > baseRank) return -1;
  }
  return 0;
}

function pushBoolDelta(
  improved: string[],
  regressed: string[],
  id: string,
  before: boolean | null,
  after: boolean | null,
): void {
  if (before === false && after === true) improved.push(id);
  if (before === true && after === false) regressed.push(id);
}

/** Compute per-metric signed deltas, Wilson 95% intervals, and per-question changes between two runs. */
export function compareRuns(base: EvalResultFile, candidate: EvalResultFile): RunComparison {
  const delta = (a: number | null, b: number | null) => (a === null || b === null ? null : b - a);

  const recallKeys = new Set([
    ...Object.keys(base.metrics.ranking.recallAt),
    ...Object.keys(candidate.metrics.ranking.recallAt),
  ]);

  const rows: MetricDeltaRow[] = [
    {
      label: "Correct answers",
      base: base.metrics.correctAnswers.rate,
      candidate: candidate.metrics.correctAnswers.rate,
      delta: delta(base.metrics.correctAnswers.rate, candidate.metrics.correctAnswers.rate),
      baseCi: wilsonInterval95(
        base.metrics.correctAnswers.correct,
        base.metrics.correctAnswers.evaluable,
      ),
      candidateCi: wilsonInterval95(
        candidate.metrics.correctAnswers.correct,
        candidate.metrics.correctAnswers.evaluable,
      ),
    },
    {
      label: "Correct citations",
      base: base.metrics.correctCitations.rate,
      candidate: candidate.metrics.correctCitations.rate,
      delta: delta(base.metrics.correctCitations.rate, candidate.metrics.correctCitations.rate),
      baseCi: wilsonInterval95(
        base.metrics.correctCitations.correct,
        base.metrics.correctCitations.answerable,
      ),
      candidateCi: wilsonInterval95(
        candidate.metrics.correctCitations.correct,
        candidate.metrics.correctCitations.answerable,
      ),
    },
    {
      label: "Correct fallbacks",
      base: base.metrics.correctFallbacks.rate,
      candidate: candidate.metrics.correctFallbacks.rate,
      delta: delta(base.metrics.correctFallbacks.rate, candidate.metrics.correctFallbacks.rate),
      baseCi: wilsonInterval95(
        base.metrics.correctFallbacks.correct,
        base.metrics.correctFallbacks.noAnswerCount,
      ),
      candidateCi: wilsonInterval95(
        candidate.metrics.correctFallbacks.correct,
        candidate.metrics.correctFallbacks.noAnswerCount,
      ),
    },
    ...[...recallKeys].map((key) => {
      const baseRate = base.metrics.ranking.recallAt[key] ?? null;
      const candRate = candidate.metrics.ranking.recallAt[key] ?? null;
      return {
        label: `Recall${key}`,
        base: baseRate,
        candidate: candRate,
        delta: delta(baseRate, candRate),
        baseCi:
          baseRate === null
            ? null
            : wilsonInterval95(
                Math.round(baseRate * base.metrics.ranking.answerableCount),
                base.metrics.ranking.answerableCount,
              ),
        candidateCi:
          candRate === null
            ? null
            : wilsonInterval95(
                Math.round(candRate * candidate.metrics.ranking.answerableCount),
                candidate.metrics.ranking.answerableCount,
              ),
      };
    }),
    {
      label: "MRR",
      base: base.metrics.ranking.mrr,
      candidate: candidate.metrics.ranking.mrr,
      delta: candidate.metrics.ranking.mrr - base.metrics.ranking.mrr,
      baseCi: null,
      candidateCi: null,
    },
    {
      label: "KW zero-result rate",
      base: base.metrics.keywordZeroResultRate.rate,
      candidate: candidate.metrics.keywordZeroResultRate.rate,
      delta: candidate.metrics.keywordZeroResultRate.rate - base.metrics.keywordZeroResultRate.rate,
      baseCi: wilsonInterval95(
        base.metrics.keywordZeroResultRate.zeroCount,
        base.metrics.keywordZeroResultRate.total,
      ),
      candidateCi: wilsonInterval95(
        candidate.metrics.keywordZeroResultRate.zeroCount,
        candidate.metrics.keywordZeroResultRate.total,
      ),
      lowerIsBetter: true,
    },
  ];

  const baseFaith = base.metrics.faithfulness?.score ?? null;
  const candFaith = candidate.metrics.faithfulness?.score ?? null;
  if (baseFaith !== null || candFaith !== null) {
    rows.push({
      label: "Faithfulness (manual)",
      base: baseFaith,
      candidate: candFaith,
      delta: delta(baseFaith, candFaith),
      baseCi:
        base.metrics.faithfulness && baseFaith !== null
          ? wilsonInterval95(
              base.metrics.faithfulness.supportedSentences,
              base.metrics.faithfulness.totalCitedSentences,
            )
          : null,
      candidateCi:
        candidate.metrics.faithfulness && candFaith !== null
          ? wilsonInterval95(
              candidate.metrics.faithfulness.supportedSentences,
              candidate.metrics.faithfulness.totalCitedSentences,
            )
          : null,
    });
  }

  const baseById = new Map(base.questions.map((q) => [q.id, q]));
  const changes: RunComparison["changes"] = {
    retrievalImproved: [],
    retrievalRegressed: [],
    answerImproved: [],
    answerRegressed: [],
    citationImproved: [],
    citationRegressed: [],
    fallbackImproved: [],
    fallbackRegressed: [],
  };

  for (const candQ of candidate.questions) {
    const baseQ = baseById.get(candQ.id);
    if (!baseQ) continue;
    const rankShift = isBetterRank(baseQ.firstHitRank, candQ.firstHitRank);
    if (rankShift > 0) changes.retrievalImproved.push(candQ.id);
    if (rankShift < 0) changes.retrievalRegressed.push(candQ.id);
    pushBoolDelta(
      changes.answerImproved,
      changes.answerRegressed,
      candQ.id,
      baseQ.scores.answerCorrect,
      candQ.scores.answerCorrect,
    );
    if (candQ.answerable && baseQ.answerable) {
      pushBoolDelta(
        changes.citationImproved,
        changes.citationRegressed,
        candQ.id,
        baseQ.scores.citationValid,
        candQ.scores.citationValid,
      );
    }
    pushBoolDelta(
      changes.fallbackImproved,
      changes.fallbackRegressed,
      candQ.id,
      baseQ.scores.fallbackCorrect,
      candQ.scores.fallbackCorrect,
    );
  }

  return {
    baseCommit: base.commit,
    candidateCommit: candidate.commit,
    baseCreatedAt: base.createdAt,
    candidateCreatedAt: candidate.createdAt,
    baseMode: base.mode,
    candidateMode: candidate.mode,
    rows,
    changes,
  };
}

function fmtPct(value: number | null): string {
  return value === null ? "n/a" : `${(value * 100).toFixed(1)}%`;
}

function fmtDelta(row: MetricDeltaRow): string {
  if (row.delta === null) return "n/a";
  const sign = row.delta >= 0 ? "+" : "";
  if (row.label === "MRR") return `${sign}${row.delta.toFixed(3)}`;
  return `${sign}${(row.delta * 100).toFixed(1)} pp`;
}

function fmtCi(ci: WilsonInterval | null): string {
  if (!ci) return "-";
  return `[${(ci.low * 100).toFixed(0)}%, ${(ci.high * 100).toFixed(0)}%]`;
}

export function formatComparison(comparison: RunComparison): string {
  const lines = [
    `Eval compare: ${comparison.baseCommit.slice(0, 12)} (${comparison.baseMode}) -> ${comparison.candidateCommit.slice(0, 12)} (${comparison.candidateMode})`,
    "",
    `  ${"metric".padEnd(22)} ${"base".padStart(8)} ${"cand".padStart(8)} ${"delta".padStart(10)}  cand 95% Wilson CI`,
    ...comparison.rows.map((row) => {
      const baseText =
        row.label === "MRR" && row.base !== null ? row.base.toFixed(3) : fmtPct(row.base);
      const candText =
        row.label === "MRR" && row.candidate !== null
          ? row.candidate.toFixed(3)
          : fmtPct(row.candidate);
      return `  ${row.label.padEnd(22)} ${baseText.padStart(8)} ${candText.padStart(8)} ${fmtDelta(row).padStart(10)}  ${fmtCi(row.candidateCi)}`;
    }),
    "",
    `Per-question deltas (IDs only):`,
    `  retrieval +: ${comparison.changes.retrievalImproved.join(", ") || "none"} | -: ${comparison.changes.retrievalRegressed.join(", ") || "none"}`,
    `  answers   +: ${comparison.changes.answerImproved.join(", ") || "none"} | -: ${comparison.changes.answerRegressed.join(", ") || "none"}`,
    `  citations +: ${comparison.changes.citationImproved.join(", ") || "none"} | -: ${comparison.changes.citationRegressed.join(", ") || "none"}`,
    `  fallbacks +: ${comparison.changes.fallbackImproved.join(", ") || "none"} | -: ${comparison.changes.fallbackRegressed.join(", ") || "none"}`,
  ];
  return lines.join("\n");
}

function main(): number {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      dir: { type: "string", default: DEFAULT_RESULTS_DIR },
    },
  });
  if (positionals.length !== 2) {
    process.stderr.write("usage: bun run eval:compare <base> <candidate> [--dir <results-dir>]\n");
    return 2;
  }

  const resultsDir = resolve(values.dir);
  const basePath = resolveResultPath(positionals[0], resultsDir);
  const candidatePath = resolveResultPath(positionals[1], resultsDir);
  const comparison = compareRuns(loadResultFile(basePath), loadResultFile(candidatePath));
  process.stdout.write(`${formatComparison(comparison)}\n`);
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
