import "server-only";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { Embedder, LanguageModel } from "@/server/ai/ports";
import { getEnv, type Env } from "@/server/config/env";
import { PROMPT_VERSION } from "@/server/modules/chat";
import {
  InputError,
  checkEvalInputs,
  evalChunkRowSchema,
  evalQuestionRowSchema,
  parseJsonl,
  type EvalQuestionRow,
} from "./inputs";
import { EmbeddingCache, cachedEmbedder } from "./retrieval/embeddingCache";
import { extractiveFakeLanguageModel, runEvaluation, type EvalRunSummary } from "./runner";

const REPO_ROOT = resolve(import.meta.dirname, "../../../..");
const PRIVATE_DIR = resolve(REPO_ROOT, "fixtures/private/eval");

/**
 * Refuse `--mode gateway` while `AI_CHAT_FALLBACK_MODEL` is set (#287), so eval results
 * never attribute fallback answers to `AI_CHAT_MODEL`.
 */
export function assertGatewayEvalConfig(env: Pick<Env, "AI_CHAT_FALLBACK_MODEL"> = getEnv()): void {
  if (env.AI_CHAT_FALLBACK_MODEL) {
    throw new Error(
      "Cannot run --mode gateway while AI_CHAT_FALLBACK_MODEL is set; unset it so every answer is attributed to AI_CHAT_MODEL.",
    );
  }
}

/**
 * Resolve the result JSON destination without silent overwrites (#102):
 * - With explicit `--out`, fail unless `--force` is set.
 * - With the default `<commit>.json`, append `-2`, `-3`, ... when an earlier run exists unless `--force` is set.
 */
export function resolveOutputPath(
  defaultPath: string,
  explicitOut: string | undefined,
  force: boolean,
): string {
  if (explicitOut !== undefined) {
    const target = resolve(explicitOut);
    if (existsSync(target) && !force) {
      throw new Error(
        `Refusing to overwrite existing result file: ${target}. Pass --force to overwrite.`,
      );
    }
    return target;
  }

  const baseTarget = resolve(defaultPath);
  if (!existsSync(baseTarget) || force) return baseTarget;

  const dotIndex = baseTarget.lastIndexOf(".");
  const stem = dotIndex === -1 ? baseTarget : baseTarget.slice(0, dotIndex);
  const ext = dotIndex === -1 ? "" : baseTarget.slice(dotIndex);
  for (let index = 2; ; index++) {
    const candidate = `${stem}-${index}${ext}`;
    if (!existsSync(candidate)) return candidate;
  }
}

function git(args: string[]): string | null {
  try {
    return execFileSync("git", args, { cwd: REPO_ROOT, encoding: "utf8" }).trim();
  } catch {
    return null;
  }
}

interface ModeAdapters {
  embedder: Embedder;
  embeddingModel: string;
  chatModel: string;
  languageModel: LanguageModel;
}

const MODES = new Map<string, () => Promise<ModeAdapters>>([
  [
    "fake",
    async () => ({
      embedder: (await import("@/server/ai/adapters/fake")).fakeWordEmbedder,
      embeddingModel: "fake-word-hash-v1",
      chatModel: "fake-extractive-v1",
      languageModel: extractiveFakeLanguageModel,
    }),
  ],
  [
    "gateway",
    async () => {
      const env = getEnv();
      assertGatewayEvalConfig(env);
      const { gatewayEmbedder, gatewayLanguageModel, embeddingModelInfo } =
        await import("@/server/ai/adapters/gateway");
      const { model, dimensions } = embeddingModelInfo();
      return {
        embedder: gatewayEmbedder,
        embeddingModel: `${model}@${dimensions}`,
        chatModel: env.AI_CHAT_MODEL,
        languageModel: gatewayLanguageModel,
      };
    },
  ],
]);

export function formatEvalTerminalReport(summary: EvalRunSummary, header: string): string {
  const pct = (value: number | null) => (value === null ? "n/a" : `${(value * 100).toFixed(1)}%`);
  const { metrics } = summary;
  const lines = [
    header,
    `${summary.chunkCount} chunks, ${summary.questionCount} questions (${summary.answerableCount} answerable, ${summary.noAnswerCount} no-answer)`,
    "",
    "Metrics (AC1 & AC2)",
    `  Correct answers    ${metrics.correctAnswers.correct}/${metrics.correctAnswers.evaluable} (${pct(metrics.correctAnswers.rate)})`,
    `  Correct citations  ${metrics.correctCitations.correct}/${metrics.correctCitations.answerable} (${pct(metrics.correctCitations.rate)})`,
    `  Correct fallbacks  ${metrics.correctFallbacks.correct}/${metrics.correctFallbacks.noAnswerCount} (${pct(metrics.correctFallbacks.rate)}, false fallbacks: ${metrics.correctFallbacks.falseFallbackCount})`,
    ...Object.entries(metrics.ranking.recallAt).map(
      ([k, v]) => `  Recall${k.padEnd(13)}${v.toFixed(3)} (${pct(v)})`,
    ),
    `  MRR                ${metrics.ranking.mrr.toFixed(3)}`,
    `  KW zero-result     ${metrics.keywordZeroResultRate.zeroCount}/${metrics.keywordZeroResultRate.total} (${pct(metrics.keywordZeroResultRate.rate)})`,
    `  Rewrite            ${summary.rewriteEnabled ? "on" : "off"} (${summary.rewriteStats.rewrittenCount}/${summary.questionCount} rewritten, ${summary.rewriteStats.totalModelCalls} model calls: ${summary.rewriteStats.rewriteModelCalls} rewrite + ${summary.rewriteStats.generateModelCalls} generate, avg rewrite ${summary.rewriteStats.avgRewriteMs} ms, avg total ${summary.rewriteStats.avgDurationMs} ms)`,
    `  Faithfulness       ${metrics.faithfulness.score === null ? "pending manual review (20-30 answers)" : `${metrics.faithfulness.supportedSentences}/${metrics.faithfulness.totalCitedSentences} (${pct(metrics.faithfulness.score)})`}`,
    "",
    "Per question (IDs and numbers only)",
    `  ${"id".padEnd(14)} ${"outcome".padEnd(14)} ${"hit".padStart(4)} ${"ans".padStart(4)} ${"cite".padStart(4)} ${"fb".padStart(4)} ${"rw".padStart(3)} ${"mc".padStart(3)} ${"rwms".padStart(5)} ${"vec1".padStart(6)} ${"kw".padStart(3)}`,
    ...summary.questions.map((q) => {
      const hit = q.answerable ? (q.firstHitRank === null ? "miss" : String(q.firstHitRank)) : "-";
      const ans = q.scores.answerCorrect === null ? "-" : q.scores.answerCorrect ? "ok" : "fail";
      const cite = q.answerable ? (q.scores.citationValid ? "ok" : "fail") : "-";
      const fb = q.scores.fallbackCorrect === null ? "-" : q.scores.fallbackCorrect ? "ok" : "fail";
      const rw = q.rewritten ? "yes" : "no";
      return `  ${q.id.padEnd(14)} ${q.outcome.padEnd(14)} ${hit.padStart(4)} ${ans.padStart(4)} ${cite.padStart(4)} ${fb.padStart(4)} ${rw.padStart(3)} ${String(q.modelCalls).padStart(3)} ${String(q.rewriteLatencyMs).padStart(5)} ${q.top1VectorSimilarity.toFixed(3).padStart(6)} ${String(q.keywordResultCount).padStart(3)}`;
    }),
  ];
  return lines.join("\n");
}

function loadQuestions(primaryPath: string, extraNoAnswerPath?: string): EvalQuestionRow[] {
  const primary = parseJsonl(readFileSync(primaryPath, "utf8"), evalQuestionRowSchema, primaryPath);
  if (!extraNoAnswerPath) return primary;
  const extra = parseJsonl(
    readFileSync(extraNoAnswerPath, "utf8"),
    evalQuestionRowSchema,
    extraNoAnswerPath,
  );
  return [...primary, ...extra];
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      chunks: { type: "string", default: resolve(PRIVATE_DIR, "chunks.jsonl") },
      questions: { type: "string", default: resolve(PRIVATE_DIR, "tuning/questions.jsonl") },
      "no-answer": { type: "string" },
      mode: { type: "string", default: "fake" },
      out: { type: "string" },
      force: { type: "boolean", default: false },
      cache: { type: "string", default: resolve(PRIVATE_DIR, "embedding-cache.json") },
      "no-cache": { type: "boolean", default: false },
      "no-rewrite": { type: "boolean", default: false },
    },
  });

  const load = MODES.get(values.mode);
  if (!load) {
    process.stderr.write(`--mode must be one of: ${[...MODES.keys()].join(", ")}\n`);
    return 2;
  }

  const chunksPath = resolve(values.chunks);
  const questionsPath = resolve(values.questions);
  const defaultNoAnswer = resolve(PRIVATE_DIR, "no-answer/questions.jsonl");
  const noAnswerPath = values["no-answer"]
    ? resolve(values["no-answer"])
    : values.questions === resolve(PRIVATE_DIR, "tuning/questions.jsonl") &&
        existsSync(defaultNoAnswer)
      ? defaultNoAnswer
      : undefined;

  const chunks = parseJsonl(readFileSync(chunksPath, "utf8"), evalChunkRowSchema, values.chunks);
  const questions = loadQuestions(questionsPath, noAnswerPath);
  checkEvalInputs(chunks, questions);

  const commit = git(["rev-parse", "HEAD"]) ?? "unknown";
  const dirty = (git(["status", "--porcelain"]) ?? "") !== "";
  const outPath = resolveOutputPath(
    resolve(PRIVATE_DIR, `results/${commit.slice(0, 12)}.json`),
    values.out,
    values.force,
  );

  const adapters = await load();
  const cache = new EmbeddingCache(values["no-cache"] ? null : resolve(values.cache));
  const embedder = cachedEmbedder(adapters.embedder, adapters.embeddingModel, cache);

  const rewriteEnabled = !values["no-rewrite"];
  const summary = await runEvaluation(chunks, questions, {
    embedder,
    languageModel: adapters.languageModel,
    rewrite: rewriteEnabled,
  });

  const payload = {
    kind: "pipeline-eval",
    commit,
    dirty,
    createdAt: new Date().toISOString(),
    mode: values.mode,
    promptVersion: PROMPT_VERSION,
    models: {
      embedding: adapters.embeddingModel,
      chat: adapters.chatModel,
    },
    inputs: {
      chunks: relative(REPO_ROOT, chunksPath),
      questions: relative(REPO_ROOT, questionsPath),
      ...(noAnswerPath ? { noAnswerQuestions: relative(REPO_ROOT, noAnswerPath) } : {}),
    },
    embeddings: embedder.stats,
    ...summary,
  };

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`);

  const header = `Pipeline eval, mode=${values.mode} (${adapters.embeddingModel} + ${adapters.chatModel}), commit ${commit.slice(0, 12)}${dirty ? " +local changes" : ""}`;
  process.stdout.write(`${formatEvalTerminalReport(summary, header)}\n\n`);
  process.stdout.write(
    `Embeddings: ${embedder.stats.fromCache} from cache, ${embedder.stats.embedded} new\n`,
  );
  process.stdout.write(`Results: ${outPath}\n`);
  return 0;
}

if (import.meta.main) {
  main().then(
    (code) => process.exit(code),
    (error: unknown) => {
      if (error instanceof InputError) {
        process.stderr.write(`Invalid input:\n${error.problems.map((p) => `  ${p}`).join("\n")}\n`);
      } else {
        process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
      }
      process.exit(1);
    },
  );
}
