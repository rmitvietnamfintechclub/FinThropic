import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { benchmark } from "./keywordRanking";
import { cacheKey } from "./retrieval/embeddingCache";

it("requires a complete cache for custom inputs and reports only aggregates", async () => {
  const dir = mkdtempSync(join(tmpdir(), "keyword-"));
  try {
    const text = "synthetic membership policy";
    const query = "membership";
    const model = "test@2";
    const chunks = join(dir, "chunks.jsonl"),
      questions = join(dir, "questions.jsonl"),
      cache = join(dir, "cache.json");
    const gold = { documentName: "synthetic.pdf", page: 1 };
    writeFileSync(chunks, JSON.stringify({ ...gold, text, chunkId: "c1", embedText: "enriched" }));
    writeFileSync(questions, JSON.stringify({ question: query, id: "example", gold }));
    const args = ["--chunks", chunks, "--questions", questions, "--model", model, "--cache", cache];
    await expect(benchmark(args.slice(0, 4))).rejects.toThrow("together");
    await expect(benchmark(args)).rejects.toThrow("Missing");
    writeFileSync(
      cache,
      JSON.stringify({
        [cacheKey(model, "document", "enriched")]: [0, 1],
        [cacheKey(model, "query", query)]: [0, 1],
      }),
    );
    const report = await benchmark(args);
    expect(report.answerable).toBe(1);
    expect(report.results).toHaveLength(5);
    for (const row of report.results) {
      expect(row.keyword.mrr).toBe(1);
      expect(row.hybrid.recallAt["@5"]).toBe(1);
    }
    expect(JSON.stringify(report)).not.toContain(query);
    expect(JSON.stringify(report)).not.toContain(gold.documentName);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 20000);
