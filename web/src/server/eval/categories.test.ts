import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { fakeReranker, fakeWordEmbedder } from "@/server/ai/adapters/fake";
import {
  checkEvalInputs,
  EVAL_CATEGORIES,
  evalChunkRowSchema,
  evalQuestionRowSchema,
  parseJsonl,
  type EvalQuestionRow,
} from "./inputs";
import { extractiveFakeLanguageModel, runEvaluation } from "./runner";

const read = (name: string) =>
  readFileSync(resolve(import.meta.dirname, "example", `category-${name}.jsonl`), "utf8");
const chunks = parseJsonl(read("chunks"), evalChunkRowSchema, "chunks");
const questions = parseJsonl(read("questions"), evalQuestionRowSchema, "questions");

const changed = (id: string, change: Partial<EvalQuestionRow>) =>
  questions.map((question) => (question.id === id ? { ...question, ...change } : question));

describe("question categories", () => {
  it("has a synthetic example of every category", () => {
    expect(() => checkEvalInputs(chunks, questions)).not.toThrow();
    expect(new Set(questions.map(({ category }) => category))).toEqual(new Set(EVAL_CATEGORIES));
  });

  it.each([
    ["syn-turns", { history: [] }, "multi_turn needs history"],
    ["syn-conflict", { expectedFacts: ["12"] }, "conflict needs both values"],
    ["syn-none", { gold: { documentName: "synthetic-handbook.pdf", page: 1 } }, "null gold"],
    ["syn-lookup", { gold: null }, "lookup needs a gold"],
    [
      "syn-sheet",
      { gold: { documentName: "synthetic-handbook.pdf", page: 1 } },
      "spreadsheet needs a gold row",
    ],
    ["syn-sheet", { audience: "member" as const }, "gold in a member document"],
  ])("refuses %s when its shape does not fit (%#)", (id, change, message) => {
    expect(() => checkEvalInputs(chunks, changed(id, change))).toThrow(message);
  });

  it("scores each category apart and leaves clarification to a person", async () => {
    const { metrics, questions: results } = await runEvaluation(chunks, questions, {
      embedder: fakeWordEmbedder,
      languageModel: extractiveFakeLanguageModel,
      reranker: fakeReranker,
    });
    expect(Object.keys(metrics.byCategory ?? {}).toSorted()).toEqual(
      [...EVAL_CATEGORIES].toSorted(),
    );
    expect(metrics.byCategory?.clarification).toEqual({ total: 1, passed: 0, needsReview: 1 });
    expect(metrics.byCategory?.lookup).toMatchObject({ total: 1, needsReview: 0 });
    // Only the unanswerable question counts as a fallback test.
    expect(metrics.correctFallbacks.noAnswerCount).toBe(1);
    expect(results.find(({ id }) => id === "syn-clarify")?.scores.fallbackCorrect).toBeNull();
  }, 20_000);
});
