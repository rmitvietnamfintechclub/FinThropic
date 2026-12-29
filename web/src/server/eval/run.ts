import "server-only";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { Embedder, LanguageModel, Reranker } from "@/server/ai/ports";
import { getEnv, type Env } from "@/server/config/env";
import { PROMPT_VERSION } from "@/server/modules/chat";
import { CallMeter, duringStage, summarizeCalls } from "./callMeter";
import { evaluateCitationSupport, type JudgeSentenceInput } from "./citationSupport";
import {
  InputError,
  checkEvalInputs,
  evalChunkRowSchema,
  evalQuestionRowSchema,
  parseJsonl,
  type EvalQuestionRow,
} from "./inputs";
import { openProgress } from "./progress";
import { EmbeddingCache, cachedEmbedder } from "./retrieval/embeddingCache";
import {
  extractiveFakeLanguageModel,
  runEvaluation,
  type EvalRunnerDeps,
  type EvalRunSummary,
} from "./runner";
import { extractCitedSentences } from "./sentenceSplit";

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
  rewriteModel: string;
  rerankModel: string;
  languageModel: LanguageModel;
  reranker: Reranker;
  bilingual: NonNullable<EvalRunnerDeps["bilingual"]>;
}

const MODES = new Map<string, () => Promise<ModeAdapters>>([
  [
    "fake",
    async () => {
      const { fakeWordEmbedder, fakeReranker } = await import("@/server/ai/adapters/fake");
      const { englishTerms } = await import("@/server/ai/adapters/translate");
      return {
        bilingual: {
          queryRewriter: extractiveFakeLanguageModel,
          expansionEmbedder: fakeWordEmbedder,
          translate: async (question) => englishTerms(question),
        },
        embedder: fakeWordEmbedder,
        embeddingModel: "fake-word-hash-v1",
        chatModel: "fake-extractive-v1",
        rewriteModel: "fake-extractive-v1",
        rerankModel: "fake-reranker",
        languageModel: extractiveFakeLanguageModel,
        reranker: fakeReranker,
      };
    },
  ],
  [
    "gateway",
    async () => {
      const env = getEnv();
      assertGatewayEvalConfig(env);
      const {
        gatewayEmbedder,
        expansionEmbedder,
        gatewayLanguageModel,
        gatewayQueryRewriter,
        gatewayReranker,
        embeddingModelInfo,
      } = await import("@/server/ai/adapters/gateway");
      const { translateQuestion } = await import("@/server/ai/adapters/translate");
      const { model, dimensions } = embeddingModelInfo();
      return {
        bilingual: {
          queryRewriter: gatewayQueryRewriter,
          expansionEmbedder,
          translate: translateQuestion,
        },
        embedder: gatewayEmbedder,
        embeddingModel: `${model}@${dimensions}`,
        chatModel: env.AI_CHAT_MODEL,
        rewriteModel: env.AI_REWRITE_MODEL,
        rerankModel: env.AI_RERANK_MODEL,
        languageModel: gatewayLanguageModel,
        reranker: gatewayReranker,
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
    ...(metrics.answerLanguage
      ? [
          `  Answer language    ${metrics.answerLanguage.matched}/${metrics.answerLanguage.evaluable} (${pct(metrics.answerLanguage.rate)})`,
        ]
      : []),
    ...Object.entries(metrics.byLanguage ?? {}).map(
      ([language, score]) =>
        `  ${language.toUpperCase().padEnd(18)} passed ${score.passed}/${score.answerable + score.noAnswer}, citations ${score.correctCitations}/${score.answerable}, fallbacks ${score.correctFallbacks}/${score.noAnswer}, false fallbacks ${score.falseFallbacks}`,
    ),
    ...(metrics.languagePairs
      ? [
          `  Language pairs     ${metrics.languagePairs.both}/${metrics.languagePairs.pairs} pass in both, only EN ${metrics.languagePairs.onlyEn}, only VI ${metrics.languagePairs.onlyVi}, neither ${metrics.languagePairs.neither}`,
        ]
      : []),
    ...Object.entries(metrics.byCategory ?? {}).map(
      ([category, score]) =>
        `  ${category.padEnd(18)} passed ${score.passed}/${score.total - score.needsReview}${score.needsReview > 0 ? `, read by hand ${score.needsReview}` : ""}`,
    ),
    ...Object.entries(metrics.ranking.recallAt).map(
      ([k, v]) => `  Recall${k.padEnd(13)}${v.toFixed(3)} (${pct(v)})`,
    ),
    `  MRR                ${metrics.ranking.mrr.toFixed(3)}`,
    `  KW zero-result     ${metrics.keywordZeroResultRate.zeroCount}/${metrics.keywordZeroResultRate.total} (${pct(metrics.keywordZeroResultRate.rate)})`,
    `  Rewrite            ${summary.rewriteEnabled ? "on" : "off"} (${summary.rewriteStats.rewrittenCount}/${summary.questionCount} rewritten, ${summary.rewriteStats.totalModelCalls} model calls: ${summary.rewriteStats.rewriteModelCalls} rewrite + ${summary.rewriteStats.generateModelCalls} generate, avg rewrite ${summary.rewriteStats.avgRewriteMs} ms, avg total ${summary.rewriteStats.avgDurationMs} ms)`,
    `  Rerank             ${summary.rerankEnabled ? "on" : "off"} (${summary.rerankStats.rerankCalls} calls, avg rerank ${summary.rerankStats.avgRerankMs} ms)`,
    `  Supported share    ${metrics.faithfulness.supportedShare === null ? "pending review (eval:rescore --support-labels)" : `${metrics.faithfulness.supportedSentences}/${metrics.faithfulness.totalCitedSentences} (${pct(metrics.faithfulness.supportedShare)})`}`,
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

/** Names each step in the call log. The ports stay the ones of the live chat. */
function withStages(adapters: ModeAdapters): ModeAdapters {
  const embedder = (inner: Embedder): Embedder => ({
    embed: (texts, task) => duringStage("embed", () => inner.embed(texts, task)),
  });
  const model = (stage: "rewrite" | "answer", inner: LanguageModel): LanguageModel => ({
    generate: (input) => duringStage(stage, () => inner.generate(input)),
  });
  return {
    ...adapters,
    embedder: embedder(adapters.embedder),
    languageModel: model("answer", adapters.languageModel),
    reranker: {
      rerank: (...input) => duringStage("rerank", () => adapters.reranker.rerank(...input)),
    },
    bilingual: {
      ...adapters.bilingual,
      expansionEmbedder: embedder(adapters.bilingual.expansionEmbedder),
      queryRewriter: model("rewrite", adapters.bilingual.queryRewriter),
    },
  };
}

const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

function parseBudget(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const maxVnd = Number(value);
  if (!Number.isFinite(maxVnd) || maxVnd < 0) throw new Error("--max-vnd must be an amount in VND");
  return maxVnd;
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
      "no-rerank": { type: "boolean", default: false },
      search: { type: "string", default: "bilingual" },
      "judge-support": { type: "boolean", default: false },
      "max-vnd": { type: "string" },
      resume: { type: "boolean", default: false },
    },
  });

  const load = MODES.get(values.mode);
  if (!load) {
    process.stderr.write(`--mode must be one of: ${[...MODES.keys()].join(", ")}\n`);
    return 2;
  }

  if (values.search !== "bilingual" && values.search !== "hybrid") {
    process.stderr.write("--search must be one of: bilingual, hybrid\n");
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

  const maxVnd = parseBudget(values["max-vnd"]);
  if (maxVnd !== undefined && values["judge-support"]) {
    throw new Error(
      "--judge-support cannot run with --max-vnd: a stop there would lose the result",
    );
  }
  const adapters = withStages(await load());
  const inputHashes = {
    chunksSha256: sha256(readFileSync(chunksPath)),
    questionsSha256: sha256(JSON.stringify(questions)),
  };
  const reasoningEffort =
    values.mode === "gateway" ? (getEnv().AI_CHAT_REASONING_EFFORT ?? null) : null;
  const sibling = (ending: string) => outPath.replace(/(\.json)?$/, ending);
  const callsPath = sibling(".calls.jsonl");
  const meter = maxVnd === undefined ? undefined : new CallMeter(fetch, callsPath, maxVnd);
  if (meter) {
    mkdirSync(dirname(outPath), { recursive: true });
    globalThis.fetch = meter.fetch as typeof fetch;
  }
  const runIdentity = {
    commit,
    dirty,
    promptVersion: PROMPT_VERSION,
    reasoningEffort,
    ...inputHashes,
    models: [
      adapters.embeddingModel,
      adapters.chatModel,
      adapters.rewriteModel,
      adapters.rerankModel,
    ],
    search: values.search,
    rewrite: !values["no-rewrite"],
    rerank: !values["no-rerank"],
  };
  const progress =
    meter &&
    openProgress(
      sibling(".progress.jsonl"),
      sha256(JSON.stringify(runIdentity)),
      meter,
      values.resume,
    );
  const cache = new EmbeddingCache(values["no-cache"] ? null : resolve(values.cache));
  const embedder = cachedEmbedder(adapters.embedder, adapters.embeddingModel, cache);

  const rewriteEnabled = !values["no-rewrite"];
  const rerankEnabled = !values["no-rerank"];
  const summary = await runEvaluation(chunks, questions, {
    embedder,
    languageModel: adapters.languageModel,
    reranker: adapters.reranker,
    rewrite: rewriteEnabled,
    rerank: rerankEnabled,
    ...(values.search === "bilingual" ? { bilingual: adapters.bilingual } : {}),
    ...(progress ? { progress } : {}),
  });
  if (summary.stopped) {
    process.stderr.write(
      `Stopped after ${summary.questionCount} of ${questions.length} questions: ${summary.stopped}\nNo result file was written. The finished questions are kept; --resume continues.\n`,
    );
    return 1;
  }

  // Judge results stay isolated in `citationSupportJudge` so automatic verdicts never overwrite
  // hand-labelled `metrics.faithfulness.supportedShare` during `eval:compare`.
  let citationSupportJudge:
    | {
        model: string;
        answeredCount: number;
        totalSentences: number;
        supportedCount: number;
        notSupportedCount: number;
        parseFailureCount: number;
        supportedShare: number | null;
        totalTokens: number;
        estimatedInputTokens: number;
        estimatedOutputTokens: number;
        costAtFlashLitePricesUsd: number;
        avgTokensPerSentence: number;
        avgTokensPerAnswer: number;
        meanLatencyMs: number;
        p50LatencyMs: number;
        p95LatencyMs: number;
        meanAnswerLatencyMs: number;
        p95AnswerLatencyMs: number;
      }
    | undefined;
  if (values["judge-support"]) {
    const chunkTextById = new Map(chunks.map((chunk) => [chunk.chunkId, chunk.text]));
    const judgeInputs: JudgeSentenceInput[] = [];

    for (const q of summary.questions) {
      if (q.outcome !== "answered") continue;
      for (const item of extractCitedSentences(q.answer, q.retrievedChunks, q.citations)) {
        judgeInputs.push({
          questionId: q.id,
          sentenceIndex: item.sentenceIndex,
          sentence: item.sentence,
          passages: item.chunkIds.map((id) => chunkTextById.get(id) ?? ""),
        });
      }
    }

    const judgeRun = await evaluateCitationSupport(adapters.languageModel, judgeInputs);
    citationSupportJudge = {
      model: adapters.chatModel,
      answeredCount: judgeRun.answeredCount,
      totalSentences: judgeRun.totalSentences,
      supportedCount: judgeRun.supportedCount,
      notSupportedCount: judgeRun.notSupportedCount,
      parseFailureCount: judgeRun.parseFailureCount,
      supportedShare: judgeRun.supportedShare,
      totalTokens: judgeRun.totalTokens,
      estimatedInputTokens: judgeRun.estimatedInputTokens,
      estimatedOutputTokens: judgeRun.estimatedOutputTokens,
      costAtFlashLitePricesUsd: judgeRun.costAtFlashLitePricesUsd,
      avgTokensPerSentence: judgeRun.avgTokensPerSentence,
      avgTokensPerAnswer: judgeRun.avgTokensPerAnswer,
      meanLatencyMs: judgeRun.meanLatencyMs,
      p50LatencyMs: judgeRun.p50LatencyMs,
      p95LatencyMs: judgeRun.p95LatencyMs,
      meanAnswerLatencyMs: judgeRun.meanAnswerLatencyMs,
      p95AnswerLatencyMs: judgeRun.p95AnswerLatencyMs,
    };
  }

  const payload = {
    kind: "pipeline-eval",
    commit,
    dirty,
    createdAt: new Date().toISOString(),
    mode: values.mode,
    search: values.search,
    promptVersion: PROMPT_VERSION,
    models: {
      embedding: adapters.embeddingModel,
      chat: adapters.chatModel,
      rewrite: adapters.rewriteModel,
      rerank: adapters.rerankModel,
    },
    inputs: {
      chunks: relative(REPO_ROOT, chunksPath),
      questions: relative(REPO_ROOT, questionsPath),
      ...inputHashes,
      ...(noAnswerPath ? { noAnswerQuestions: relative(REPO_ROOT, noAnswerPath) } : {}),
    },
    reasoningEffort,
    embeddings: embedder.stats,
    ...(meter
      ? { cost: { maxVnd, spentVnd: meter.spentVnd, byStage: summarizeCalls(callsPath) } }
      : {}),
    ...(citationSupportJudge ? { citationSupportJudge } : {}),
    ...summary,
  };

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`);

  const header = `Pipeline eval, mode=${values.mode} (${adapters.embeddingModel} + ${adapters.chatModel}), commit ${commit.slice(0, 12)}${dirty ? " +local changes" : ""}`;
  process.stdout.write(`${formatEvalTerminalReport(summary, header)}\n\n`);
  if (citationSupportJudge) {
    const judgeShare =
      citationSupportJudge.supportedShare === null
        ? "n/a"
        : `${(citationSupportJudge.supportedShare * 100).toFixed(1)}%`;
    process.stdout.write(
      `Judge support (auto): ${citationSupportJudge.supportedCount}/${citationSupportJudge.totalSentences} (${judgeShare}; est. Flash-Lite cost $${citationSupportJudge.costAtFlashLitePricesUsd.toFixed(4)}; p95 ${citationSupportJudge.p95LatencyMs}ms)\n`,
    );
  }
  process.stdout.write(
    `Embeddings: ${embedder.stats.fromCache} from cache, ${embedder.stats.embedded} new\n`,
  );
  if (meter) {
    process.stdout.write(`Cost: at most ${meter.spentVnd.toFixed(0)} of ${maxVnd} VND\n`);
  }
  if (summary.failures.length > 0) {
    process.stdout.write(
      `Technical errors, not scored: ${summary.failures.map(({ id }) => id).join(", ")}\n`,
    );
  }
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
