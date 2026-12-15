import "server-only";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { fakeWordEmbedder } from "@/server/ai/adapters/fake";
import type { EmbedTask } from "@/server/ai/ports";
import { KEYWORD_SEARCH_LIMIT, VECTOR_SEARCH_LIMIT, mergeRrf } from "@/server/modules/chat";
import {
  checkEvalInputs,
  evalChunkRowSchema,
  evalQuestionRowSchema,
  matchesGold,
  parseJsonl,
  type EvalGold,
  type EvalChunkRow,
} from "./inputs";
import { cacheKey, EmbeddingCache } from "./retrieval/embeddingCache";
import { rankingMetrics, spread } from "./retrieval/metrics";
import { createSqlEvalSearchRepository, RANKINGS } from "./sqlSearch";

function outcome(
  matches: Pick<
    EvalChunkRow,
    "documentName" | "page" | "text" | "sheet" | "row" | "rowEnd" | "section"
  >[],
  gold: EvalGold,
) {
  const rank = matches.findIndex((m) => matchesGold(m, gold)) + 1;
  return { answerable: true, firstHitRank: rank || null, top1Similarity: 0 };
}

export async function benchmark(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      chunks: { type: "string" },
      questions: { type: "string" },
      cache: { type: "string" },
      model: { type: "string" },
    },
  });
  // Fake embeddings are only for the bundled smoke test. Never silently use
  // them on private inputs or fill gaps in the paid cache with network calls.
  const smoke = args.length === 0;
  const { chunks, questions, cache, model } = values;
  if (!smoke && (!chunks || !questions || !cache || !model)) {
    throw new Error("Pass --chunks, --questions, --cache and --model together");
  }
  const example = (name: string) => resolve(import.meta.dirname, "example", name + ".jsonl");
  const corpus = parseJsonl(
    readFileSync(chunks ?? example("chunks"), "utf8"),
    evalChunkRowSchema,
    "chunks",
  );
  const rows = parseJsonl(
    readFileSync(questions ?? example("questions"), "utf8"),
    evalQuestionRowSchema,
    "questions",
  );
  checkEvalInputs(corpus, rows);
  const queries = rows.flatMap(({ question, gold }) => (gold ? [{ question, gold }] : []));
  if (!queries.length) throw new Error("No answerable questions");
  const saved = new EmbeddingCache(cache ?? null);
  async function vectors(texts: string[], task: EmbedTask) {
    if (smoke) return fakeWordEmbedder.embed(texts, task);
    return texts.map((text) => {
      const vector = saved.get(cacheKey(model!, task, text));
      if (!vector?.length || !vector.some((n) => n !== 0))
        throw new Error("Missing or empty cached vector for " + task);
      return vector;
    });
  }
  const documents = await vectors(
    corpus.map((c) => c.embedText ?? c.text),
    "document",
  );
  const embeddings = await vectors(
    queries.map((q) => q.question),
    "query",
  );
  const repo = await createSqlEvalSearchRepository(corpus, documents);
  try {
    const ranks = Object.keys(RANKINGS) as (keyof typeof RANKINGS)[];
    const results = [];
    await repo.useRanking("cd0");
    const vectorHits = await Promise.all(
      embeddings.map((e) => repo.searchVector(e, VECTOR_SEARCH_LIMIT)),
    );
    for (const rank of ranks) {
      await repo.useRanking(rank);
      const keyword = [],
        hybrid = [],
        elapsed = [];
      await repo.searchKeyword(queries[0].question, KEYWORD_SEARCH_LIMIT);
      for (const [i, { question, gold }] of queries.entries()) {
        const start = performance.now();
        const hits = await repo.searchKeyword(question, KEYWORD_SEARCH_LIMIT);
        elapsed.push(performance.now() - start);
        keyword.push(outcome(hits, gold));
        const fused = mergeRrf(vectorHits[i], hits).map((m) => m.chunk);
        hybrid.push(outcome(fused, gold));
      }
      results.push({
        rank,
        keyword: rankingMetrics(keyword, [5]),
        hybrid: rankingMetrics(hybrid, [5]),
        keywordMs: spread(elapsed),
      });
    }
    return {
      model: model ?? "synthetic smoke (fake-word-hash-v1)",
      chunks: corpus.length,
      answerable: queries.length,
      results,
    };
  } finally {
    await repo.close();
  }
}

if (import.meta.main) {
  benchmark(process.argv.slice(2)).then(
    (report) => process.stdout.write(JSON.stringify(report, null, 2) + "\n"),
    () => {
      // Errors from validation and SQL can include private document names or text.
      process.stderr.write(
        "Ranking benchmark failed. Check the JSONL inputs, model and cached vectors. No network fallback.\n",
      );
      process.exitCode = 1;
    },
  );
}
