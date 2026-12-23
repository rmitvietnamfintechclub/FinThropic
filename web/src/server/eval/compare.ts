import "server-only";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import { evalBaselineFileSchema, evalMetricsSchema } from "./baseline";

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

export const evalResultFileSchema = z.object({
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
  inputs: z.object({
    chunks: z.string(),
    questions: z.string(),
    noAnswerQuestions: z.string().optional(),
  }),
  chunkCount: z.int().nonnegative(),
  questionCount: z.int().nonnegative(),
  answerableCount: z.int().nonnegative(),
  noAnswerCount: z.int().nonnegative(),
  metrics: evalMetricsSchema,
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

export const evalComparableFileSchema = z.discriminatedUnion("kind", [
  evalResultFileSchema,
  evalBaselineFileSchema,
]);

export type EvalResultFile = z.infer<typeof evalResultFileSchema>;
export type EvalComparableFile = z.infer<typeof evalComparableFileSchema>;

export interface RunDifference {
  field: string;
  base: string;
  candidate: string;
}

export interface CompareOptions {
  allowMismatch?: boolean;
}

export interface RunMetadata {
  kind: EvalComparableFile["kind"];
  commit: string;
  dirty: boolean;
  createdAt: string;
  mode: string;
  search: string;
  models: { embedding: string; chat: string };
  promptVersion: string;
  chunkCount: number;
  questionCount: number;
  inputs?: { chunks: string; questions: string; noAnswerQuestions?: string };
}

export interface MetricDeltaRow {
  label: string;
  base: number | null;
  candidate: number | null;
  delta: number | null;
  baseCi: WilsonInterval | null;
  candidateCi: WilsonInterval | null;
  format: "pct" | "decimal";
  lowerIsBetter?: boolean;
}

export interface QuestionChanges {
  retrievalImproved: string[];
  retrievalRegressed: string[];
  answerImproved: string[];
  answerRegressed: string[];
  citationImproved: string[];
  citationRegressed: string[];
  fallbackImproved: string[];
  fallbackRegressed: string[];
}

export interface RunComparison {
  baseCommit: string;
  candidateCommit: string;
  baseCreatedAt: string;
  candidateCreatedAt: string;
  baseMode: string;
  candidateMode: string;
  baseDirty: boolean;
  candidateDirty: boolean;
  baseMetadata: RunMetadata;
  candidateMetadata: RunMetadata;
  differences: RunDifference[];
  rows: MetricDeltaRow[];
  changes: QuestionChanges | null;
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

function parseRerunName(filename: string): { stem: string; rerunIndex: number } {
  const base = filename.endsWith(".json") ? filename.slice(0, -5) : filename;
  const rerunMatch = /^(.+)-(\d+)$/.exec(base);
  if (rerunMatch) {
    return { stem: rerunMatch[1], rerunIndex: Number(rerunMatch[2]) };
  }
  return { stem: base, rerunIndex: 1 };
}

function readCreatedAtMs(filePath: string): number {
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as { createdAt?: unknown };
    if (typeof parsed.createdAt !== "string") return Number.NEGATIVE_INFINITY;
    const ms = Date.parse(parsed.createdAt);
    return Number.isFinite(ms) ? ms : Number.NEGATIVE_INFINITY;
  } catch {
    return Number.NEGATIVE_INFINITY;
  }
}

function findMatchingResult(prefix: string, resultsDir: string): string | null {
  if (!prefix || !isDirectory(resultsDir)) return null;

  // Explicit filename (`<commit>.json`) or explicit rerun suffix (`<commit>-2`) picks that exact file.
  if (prefix.endsWith(".json")) {
    const exactFile = resolve(resultsDir, prefix);
    return isRegularFile(exactFile) ? exactFile : null;
  }
  if (/-\d+$/.test(prefix)) {
    const exactRerun = resolve(resultsDir, `${prefix}.json`);
    return isRegularFile(exactRerun) ? exactRerun : null;
  }

  const allJson = readdirSync(resultsDir).filter(
    (name) => name.endsWith(".json") && isRegularFile(resolve(resultsDir, name)),
  );
  const matching = allJson.filter((name) => name.slice(0, -5).startsWith(prefix));
  if (matching.length === 0) return null;

  const exactCommitFiles = matching.filter((name) => parseRerunName(name).stem === prefix);
  const candidates = exactCommitFiles.length > 0 ? exactCommitFiles : matching;

  const distinctStems = new Set(candidates.map((name) => parseRerunName(name).stem));
  if (distinctStems.size > 1) {
    throw new Error(
      `Ambiguous result prefix "${prefix}" in ${resultsDir}: ${candidates.sort().join(", ")}`,
    );
  }

  const scored = candidates.map((name) => {
    const fullPath = resolve(resultsDir, name);
    const { rerunIndex } = parseRerunName(name);
    return { name, fullPath, createdAtMs: readCreatedAtMs(fullPath), rerunIndex };
  });
  scored.sort(
    (a, b) =>
      b.createdAtMs - a.createdAtMs || b.rerunIndex - a.rerunIndex || b.name.localeCompare(a.name),
  );
  return scored[0].fullPath;
}

function findExplicitRerun(
  rawBase: string,
  shortBase: string,
  rerunNum: number,
  resultsDir: string,
): string | null {
  if (!isDirectory(resultsDir)) return null;

  for (const base of rawBase === shortBase ? [rawBase] : [rawBase, shortBase]) {
    const exactFile = resolve(resultsDir, `${base}-${rerunNum}.json`);
    if (isRegularFile(exactFile)) return exactFile;
  }

  const allJson = readdirSync(resultsDir).filter(
    (name) => name.endsWith(".json") && isRegularFile(resolve(resultsDir, name)),
  );
  const matching = allJson.filter((name) => {
    const parsed = parseRerunName(name);
    return (
      parsed.rerunIndex === rerunNum &&
      (parsed.stem.startsWith(shortBase) ||
        (rawBase !== shortBase && parsed.stem.startsWith(rawBase)))
    );
  });
  if (matching.length === 0) return null;

  const exactStemMatches = matching.filter((name) => {
    const { stem } = parseRerunName(name);
    return stem === rawBase || stem === shortBase;
  });
  const candidates = exactStemMatches.length > 0 ? exactStemMatches : matching;
  const distinctStems = new Set(candidates.map((name) => parseRerunName(name).stem));
  if (distinctStems.size > 1) {
    throw new Error(
      `Ambiguous result prefix "${shortBase}-${rerunNum}" in ${resultsDir}: ${candidates.sort().join(", ")}`,
    );
  }
  return resolve(resultsDir, candidates[0]);
}

/**
 * Resolve a run reference to a stored JSON file path: accepts a direct file path,
 * a commit id/prefix under `resultsDir`, or a git ref (`HEAD~1`, `HEAD`, branch name).
 * When a commit has multiple reruns (`<commit>.json`, `<commit>-2.json`, ...), resolves to the
 * newest run by `createdAt`; pass an explicit file path or `<commit>-2` to target a specific rerun.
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

  if (trimmed.endsWith(".json")) {
    const inRepo = resolve(REPO_ROOT, trimmed);
    if (isRegularFile(inRepo)) return inRepo;
    const exactInDir = isDirectory(resultsDir) ? resolve(resultsDir, trimmed) : null;
    if (exactInDir && isRegularFile(exactInDir)) return exactInDir;
    throw new Error(`No eval result file found for "${trimmed}" (checked path and ${resultsDir})`);
  }

  const rerunMatch = /^(.+)-(\d+)$/.exec(trimmed);
  const commit = resolveGitRef(trimmed);
  if (rerunMatch && !commit) {
    const rawBase = rerunMatch[1];
    const rerunNum = Number(rerunMatch[2]);
    const shortBase = /^[0-9a-f]{13,40}$/i.test(rawBase) ? rawBase.slice(0, 12) : rawBase;
    const byExplicitRerun = findExplicitRerun(rawBase, shortBase, rerunNum, resultsDir);
    if (byExplicitRerun) return byExplicitRerun;
    throw new Error(
      `No eval result file found for "${trimmed}" (checked explicit rerun in ${resultsDir})`,
    );
  }

  const byRef = findMatchingResult(trimmed, resultsDir);
  if (byRef) return byRef;

  if (trimmed.length > 12) {
    const byShortRef = findMatchingResult(trimmed.slice(0, 12), resultsDir);
    if (byShortRef) return byShortRef;
  }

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

export function loadResultFile(path: string): EvalComparableFile {
  const parsed = evalComparableFileSchema.safeParse(JSON.parse(readFileSync(path, "utf8")));
  if (!parsed.success) {
    throw new Error(
      `Invalid eval result file ${path}: ${parsed.error.issues[0]?.message ?? "bad JSON"}`,
    );
  }
  return parsed.data;
}

function checkQuestionIdSets(
  baseQuestions: EvalResultFile["questions"],
  candidateQuestions: EvalResultFile["questions"],
): void {
  const baseIds = new Set(baseQuestions.map((q) => q.id));
  const candIds = new Set(candidateQuestions.map((q) => q.id));
  if (baseIds.size !== baseQuestions.length || candIds.size !== candidateQuestions.length) {
    throw new Error("Cannot compare runs with duplicate question IDs.");
  }

  const missingInCandidate = [...baseIds].filter((id) => !candIds.has(id));
  const extraInCandidate = [...candIds].filter((id) => !baseIds.has(id));
  if (missingInCandidate.length > 0 || extraInCandidate.length > 0) {
    const parts: string[] = [];
    if (missingInCandidate.length > 0) {
      parts.push(
        `missing in candidate (${missingInCandidate.length}): ${missingInCandidate.join(", ")}`,
      );
    }
    if (extraInCandidate.length > 0) {
      parts.push(`extra in candidate (${extraInCandidate.length}): ${extraInCandidate.join(", ")}`);
    }
    throw new Error(`Cannot compare runs with different question sets: ${parts.join("; ")}`);
  }
}

function collectMetadataDifferences(
  base: EvalComparableFile,
  candidate: EvalComparableFile,
): RunDifference[] {
  const checks: [string, string, string][] = [
    ["mode", base.mode, candidate.mode],
    ["models.embedding", base.models.embedding, candidate.models.embedding],
    ["models.chat", base.models.chat, candidate.models.chat],
    ["search", base.search, candidate.search],
    ["promptVersion", base.promptVersion, candidate.promptVersion],
    ...(base.kind === "pipeline-eval" && candidate.kind === "pipeline-eval"
      ? ([
          ["inputs.chunks", base.inputs.chunks, candidate.inputs.chunks],
          ["inputs.questions", base.inputs.questions, candidate.inputs.questions],
          [
            "inputs.noAnswerQuestions",
            base.inputs.noAnswerQuestions ?? "(none)",
            candidate.inputs.noAnswerQuestions ?? "(none)",
          ],
        ] satisfies [string, string, string][])
      : []),
    ["chunkCount", String(base.chunkCount), String(candidate.chunkCount)],
  ];
  return checks
    .filter(([, baseVal, candVal]) => baseVal !== candVal)
    .map(([field, baseVal, candVal]) => ({ field, base: baseVal, candidate: candVal }));
}

function extractMetadata(run: EvalComparableFile): RunMetadata {
  return {
    kind: run.kind,
    commit: run.commit,
    dirty: run.dirty,
    createdAt: run.createdAt,
    mode: run.mode,
    search: run.search,
    models: run.models,
    promptVersion: run.promptVersion,
    chunkCount: run.chunkCount,
    questionCount: run.questionCount,
    ...(run.kind === "pipeline-eval" ? { inputs: run.inputs } : {}),
  };
}

function proportionRow(
  label: string,
  baseCounts: { successes: number; total: number; rate: number | null },
  candCounts: { successes: number; total: number; rate: number | null },
  lowerIsBetter = false,
): MetricDeltaRow {
  return {
    label,
    base: baseCounts.rate,
    candidate: candCounts.rate,
    delta:
      baseCounts.rate === null || candCounts.rate === null
        ? null
        : candCounts.rate - baseCounts.rate,
    baseCi: wilsonInterval95(baseCounts.successes, baseCounts.total),
    candidateCi: wilsonInterval95(candCounts.successes, candCounts.total),
    format: "pct",
    ...(lowerIsBetter ? { lowerIsBetter: true } : {}),
  };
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

function checkBaselineCounts(base: EvalComparableFile, candidate: EvalComparableFile): void {
  if (
    base.questionCount !== candidate.questionCount ||
    base.answerableCount !== candidate.answerableCount ||
    base.noAnswerCount !== candidate.noAnswerCount
  ) {
    throw new Error(
      `Cannot compare runs with different question counts: base=${base.questionCount} (${base.answerableCount} answerable, ${base.noAnswerCount} no-answer) vs candidate=${candidate.questionCount} (${candidate.answerableCount} answerable, ${candidate.noAnswerCount} no-answer)`,
    );
  }
}

function computeQuestionChanges(
  baseQuestions: EvalResultFile["questions"],
  candidateQuestions: EvalResultFile["questions"],
): QuestionChanges {
  const baseById = new Map(baseQuestions.map((q) => [q.id, q]));
  const changes: QuestionChanges = {
    retrievalImproved: [],
    retrievalRegressed: [],
    answerImproved: [],
    answerRegressed: [],
    citationImproved: [],
    citationRegressed: [],
    fallbackImproved: [],
    fallbackRegressed: [],
  };

  for (const candQ of candidateQuestions) {
    const baseQ = baseById.get(candQ.id)!;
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
  return changes;
}

/**
 * Validate comparability and compute signed deltas, Wilson 95% intervals for both runs,
 * and per-question changes between two runs. Differing question ID sets or baseline counts always
 * throw; differing setup metadata (`mode`, `models`, `promptVersion`, `inputs`, `chunkCount`)
 * throws unless `{ allowMismatch: true }` is passed.
 */
export function compareRuns(
  base: EvalComparableFile,
  candidate: EvalComparableFile,
  options: CompareOptions = {},
): RunComparison {
  if (base.kind === "pipeline-eval" && candidate.kind === "pipeline-eval") {
    checkQuestionIdSets(base.questions, candidate.questions);
  } else {
    checkBaselineCounts(base, candidate);
  }

  const differences = collectMetadataDifferences(base, candidate);
  if (differences.length > 0 && !options.allowMismatch) {
    const details = differences.map((d) => `${d.field}: ${d.base} -> ${d.candidate}`).join("; ");
    throw new Error(
      `Runs are not directly comparable (${details}). Pass --allow-mismatch to compare anyway.`,
    );
  }

  const recallKeys = new Set([
    ...Object.keys(base.metrics.ranking.recallAt),
    ...Object.keys(candidate.metrics.ranking.recallAt),
  ]);

  const rows: MetricDeltaRow[] = [
    proportionRow(
      "Correct answers",
      {
        successes: base.metrics.correctAnswers.correct,
        total: base.metrics.correctAnswers.evaluable,
        rate: base.metrics.correctAnswers.rate,
      },
      {
        successes: candidate.metrics.correctAnswers.correct,
        total: candidate.metrics.correctAnswers.evaluable,
        rate: candidate.metrics.correctAnswers.rate,
      },
    ),
    proportionRow(
      "Correct citations",
      {
        successes: base.metrics.correctCitations.correct,
        total: base.metrics.correctCitations.answerable,
        rate: base.metrics.correctCitations.rate,
      },
      {
        successes: candidate.metrics.correctCitations.correct,
        total: candidate.metrics.correctCitations.answerable,
        rate: candidate.metrics.correctCitations.rate,
      },
    ),
    proportionRow(
      "Correct fallbacks",
      {
        successes: base.metrics.correctFallbacks.correct,
        total: base.metrics.correctFallbacks.noAnswerCount,
        rate: base.metrics.correctFallbacks.rate,
      },
      {
        successes: candidate.metrics.correctFallbacks.correct,
        total: candidate.metrics.correctFallbacks.noAnswerCount,
        rate: candidate.metrics.correctFallbacks.rate,
      },
    ),
    ...[...recallKeys].map((key) => {
      const baseRate = base.metrics.ranking.recallAt[key] ?? null;
      const candRate = candidate.metrics.ranking.recallAt[key] ?? null;
      return proportionRow(
        `Recall${key}`,
        {
          successes:
            baseRate === null ? 0 : Math.round(baseRate * base.metrics.ranking.answerableCount),
          total: baseRate === null ? 0 : base.metrics.ranking.answerableCount,
          rate: baseRate,
        },
        {
          successes:
            candRate === null
              ? 0
              : Math.round(candRate * candidate.metrics.ranking.answerableCount),
          total: candRate === null ? 0 : candidate.metrics.ranking.answerableCount,
          rate: candRate,
        },
      );
    }),
    {
      label: "MRR",
      base: base.metrics.ranking.mrr,
      candidate: candidate.metrics.ranking.mrr,
      delta: candidate.metrics.ranking.mrr - base.metrics.ranking.mrr,
      baseCi: null,
      candidateCi: null,
      format: "decimal",
    },
    proportionRow(
      "KW zero-result rate",
      {
        successes: base.metrics.keywordZeroResultRate.zeroCount,
        total: base.metrics.keywordZeroResultRate.total,
        rate: base.metrics.keywordZeroResultRate.rate,
      },
      {
        successes: candidate.metrics.keywordZeroResultRate.zeroCount,
        total: candidate.metrics.keywordZeroResultRate.total,
        rate: candidate.metrics.keywordZeroResultRate.rate,
      },
      true,
    ),
  ];

  const baseFaith =
    base.metrics.faithfulness?.supportedShare ?? base.metrics.faithfulness?.score ?? null;
  const candFaith =
    candidate.metrics.faithfulness?.supportedShare ?? candidate.metrics.faithfulness?.score ?? null;
  if (baseFaith !== null || candFaith !== null) {
    rows.push(
      proportionRow(
        "Faithfulness (manual)",
        {
          successes: base.metrics.faithfulness?.supportedSentences ?? 0,
          total: baseFaith !== null ? (base.metrics.faithfulness?.totalCitedSentences ?? 0) : 0,
          rate: baseFaith,
        },
        {
          successes: candidate.metrics.faithfulness?.supportedSentences ?? 0,
          total:
            candFaith !== null ? (candidate.metrics.faithfulness?.totalCitedSentences ?? 0) : 0,
          rate: candFaith,
        },
      ),
    );
  }

  const changes =
    base.kind === "pipeline-eval" && candidate.kind === "pipeline-eval"
      ? computeQuestionChanges(base.questions, candidate.questions)
      : null;

  return {
    baseCommit: base.commit,
    candidateCommit: candidate.commit,
    baseCreatedAt: base.createdAt,
    candidateCreatedAt: candidate.createdAt,
    baseMode: base.mode,
    candidateMode: candidate.mode,
    baseDirty: base.dirty,
    candidateDirty: candidate.dirty,
    baseMetadata: extractMetadata(base),
    candidateMetadata: extractMetadata(candidate),
    differences,
    rows,
    changes,
  };
}

function fmtValue(row: MetricDeltaRow, value: number | null): string {
  if (value === null) return "n/a";
  return row.format === "decimal" ? value.toFixed(3) : `${(value * 100).toFixed(1)}%`;
}

function fmtDelta(row: MetricDeltaRow): string {
  if (row.delta === null) return "n/a";
  const sign = row.delta >= 0 ? "+" : "";
  if (row.format === "decimal") return `${sign}${row.delta.toFixed(3)}`;
  return `${sign}${(row.delta * 100).toFixed(1)} pp`;
}

function fmtDirection(row: MetricDeltaRow): string {
  if (row.delta === null) return "n/a";
  if (Math.abs(row.delta) < 1e-12) return "same";
  const improved = row.lowerIsBetter ? row.delta < 0 : row.delta > 0;
  return improved ? "better" : "worse";
}

function fmtCi(ci: WilsonInterval | null): string {
  if (!ci) return "-";
  return `[${(ci.low * 100).toFixed(0)}%, ${(ci.high * 100).toFixed(0)}%]`;
}

function formatRunLine(label: string, meta: RunMetadata): string {
  const dirtyBadge = meta.dirty ? " +dirty" : "";
  if (!meta.inputs) {
    return `  ${label.padEnd(4)}: ${meta.commit.slice(0, 12)}${dirtyBadge} | mode=${meta.mode} | search=${meta.search} | embed=${meta.models.embedding} | chat=${meta.models.chat} | prompt=${meta.promptVersion} | chunks=${meta.chunkCount} | questions=${meta.questionCount} (aggregate baseline)`;
  }
  const extraNoAns = meta.inputs.noAnswerQuestions ? ` + ${meta.inputs.noAnswerQuestions}` : "";
  return `  ${label.padEnd(4)}: ${meta.commit.slice(0, 12)}${dirtyBadge} | mode=${meta.mode} | search=${meta.search} | embed=${meta.models.embedding} | chat=${meta.models.chat} | prompt=${meta.promptVersion} | chunks=${meta.chunkCount} (${meta.inputs.chunks}) | questions=${meta.inputs.questions}${extraNoAns}`;
}

export function formatComparison(comparison: RunComparison): string {
  const dirtyFlag = comparison.baseDirty || comparison.candidateDirty;
  const noticeLines: string[] = [];
  if (comparison.differences.length > 0 || dirtyFlag) {
    noticeLines.push("", "Differences / warnings:");
    if (comparison.baseDirty || comparison.candidateDirty) {
      noticeLines.push(
        `  dirty            base=${String(comparison.baseDirty)} -> cand=${String(comparison.candidateDirty)}`,
      );
    }
    for (const diff of comparison.differences) {
      noticeLines.push(`  ${diff.field.padEnd(16)} ${diff.base} -> ${diff.candidate}`);
    }
  }

  const lines = [
    `Eval compare: ${comparison.baseCommit.slice(0, 12)}${comparison.baseDirty ? " +dirty" : ""} (${comparison.baseMode}) -> ${comparison.candidateCommit.slice(0, 12)}${comparison.candidateDirty ? " +dirty" : ""} (${comparison.candidateMode})`,
    formatRunLine("base", comparison.baseMetadata),
    formatRunLine("cand", comparison.candidateMetadata),
    ...noticeLines,
    "",
    `  ${"metric".padEnd(22)} ${"base".padStart(8)}  ${"base 95% CI".padEnd(11)} ${"cand".padStart(8)}  ${"cand 95% CI".padEnd(11)} ${"delta".padStart(10)}  dir`,
    ...comparison.rows.map(
      (row) =>
        `  ${row.label.padEnd(22)} ${fmtValue(row, row.base).padStart(8)}  ${fmtCi(row.baseCi).padEnd(11)} ${fmtValue(row, row.candidate).padStart(8)}  ${fmtCi(row.candidateCi).padEnd(11)} ${fmtDelta(row).padStart(10)}  ${fmtDirection(row)}`,
    ),
    "",
    ...(comparison.changes === null
      ? ["Per-question deltas: unavailable (aggregate baseline has no per-question rows)"]
      : [
          `Per-question deltas (IDs only):`,
          `  retrieval +: ${comparison.changes.retrievalImproved.join(", ") || "none"} | -: ${comparison.changes.retrievalRegressed.join(", ") || "none"}`,
          `  answers   +: ${comparison.changes.answerImproved.join(", ") || "none"} | -: ${comparison.changes.answerRegressed.join(", ") || "none"}`,
          `  citations +: ${comparison.changes.citationImproved.join(", ") || "none"} | -: ${comparison.changes.citationRegressed.join(", ") || "none"}`,
          `  fallbacks +: ${comparison.changes.fallbackImproved.join(", ") || "none"} | -: ${comparison.changes.fallbackRegressed.join(", ") || "none"}`,
        ]),
  ];
  return lines.join("\n");
}

function main(): number {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      dir: { type: "string", default: DEFAULT_RESULTS_DIR },
      "allow-mismatch": { type: "boolean", default: false },
    },
  });
  if (positionals.length !== 2) {
    process.stderr.write(
      "usage: bun run eval:compare <base> <candidate> [--dir <results-dir>] [--allow-mismatch]\n",
    );
    return 2;
  }

  const resultsDir = resolve(values.dir);
  const basePath = resolveResultPath(positionals[0], resultsDir);
  const candidatePath = resolveResultPath(positionals[1], resultsDir);
  const comparison = compareRuns(loadResultFile(basePath), loadResultFile(candidatePath), {
    allowMismatch: values["allow-mismatch"],
  });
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
