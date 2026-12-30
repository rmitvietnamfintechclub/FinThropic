import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { fakeWordEmbedder } from "@/server/ai/adapters/fake";
import type { Embedder, LanguageModel, Reranker } from "@/server/ai/ports";
import { FALLBACK_REPLY, RELEVANCE_THRESHOLD, createRagSteps } from "@/server/modules/chat";
import {
  checkEvalInputs,
  evalChunkRowSchema,
  evalQuestionRowSchema,
  parseJsonl,
  type EvalChunkRow,
  type EvalQuestionRow,
} from "./inputs";
import {
  GENERATE_STEP_NAME,
  REWRITE_STEP_NAME,
  assertExpectedRagSteps,
  extractiveFakeLanguageModel,
  runEvaluation,
} from "./runner";

const chunks: EvalChunkRow[] = [
  {
    chunkId: "c-pdf",
    documentName: "handbook.pdf",
    page: 2,
    text: "Membership fee per semester is 50,000 VND paid to treasurer.",
  },
  {
    chunkId: "c-docx",
    documentName: "policy.docx",
    section: "Elections > Eligibility",
    text: "Paid club members may vote in March elections.",
  },
  {
    chunkId: "c-xlsx",
    documentName: "budget.xlsx",
    sheet: "Events",
    row: 2,
    text: "[Events, rows 2-5]\nActivity | Cap\nHackathon | 2,000,000 VND",
  },
  {
    chunkId: "c-csv",
    documentName: "events.csv",
    row: 4,
    text: "[CSV, rows 4-6]\nEvent | Month\nOrientation | October",
  },
  {
    chunkId: "c-kpi",
    documentName: "ops.pdf",
    page: 3,
    text: "KPI-7 counts active club members.",
  },
];

const questions: EvalQuestionRow[] = [
  {
    id: "q-pdf",
    question: "Membership fee per semester?",
    gold: { documentName: "handbook.pdf", page: 2 },
    expectedFacts: ["50,000 VND"],
  },
  {
    id: "q-docx",
    question: "Paid club members vote in March elections?",
    gold: { documentName: "policy.docx", section: "Elections > Eligibility" },
  },
  {
    id: "q-xlsx",
    question: "Events sheet rows 2 Hackathon Activity Cap?",
    gold: { documentName: "budget.xlsx", sheet: "Events", row: 3 },
  },
  {
    id: "q-csv",
    question: "CSV rows 4 Orientation October Event Month?",
    gold: { documentName: "events.csv", row: 5 },
  },
  {
    id: "q-acronym",
    question: "KPI-7 counts active club members?",
    gold: { documentName: "ops.pdf", page: 3 },
  },
  {
    id: "q-none",
    question: "Who won the 2018 World Cup basketball tournament?",
    gold: null,
  },
];

describe("evaluation runner", () => {
  it("runs the full RAG pipeline over PDF, DOCX, XLSX, CSV, acronym, and no-answer questions", async () => {
    const summary = await runEvaluation(chunks, questions, {
      embedder: fakeWordEmbedder,
      languageModel: extractiveFakeLanguageModel,
    });

    expect(summary.chunkCount).toBe(5);
    expect(summary.questionCount).toBe(6);
    expect(summary.answerableCount).toBe(5);
    expect(summary.noAnswerCount).toBe(1);
    expect(summary.metrics.correctAnswers).toEqual({ correct: 1, evaluable: 1, rate: 1 });
    expect(summary.metrics.correctCitations.correct).toBe(5);
    expect(summary.metrics.correctFallbacks.correct).toBe(1);
    expect(summary.metrics.ranking.recallAt["@1"]).toBe(1);
    expect(summary.metrics.ranking.mrr).toBe(1);

    for (const id of ["q-pdf", "q-docx", "q-xlsx", "q-csv", "q-acronym"]) {
      const result = summary.questions.find((q) => q.id === id);
      expect(result?.firstHitRank).toBe(1);
      expect(result?.outcome).toBe("answered");
      expect(result?.scores.citationValid).toBe(true);
      expect(result?.faithfulnessReview.citedSentences).toBeGreaterThanOrEqual(1);
      expect(result?.faithfulnessReview.supportedSentences).toBeNull();
    }

    expect(summary.questions.find((q) => q.id === "q-pdf")?.citations[0]?.page).toBe(2);
    for (const nonPdfId of ["q-docx", "q-xlsx", "q-csv"]) {
      const nonPdf = summary.questions.find((q) => q.id === nonPdfId);
      expect(nonPdf?.citations[0]?.page).toBeNull();
      expect(nonPdf?.retrievedChunks[0]?.page).toBeNull();
    }

    const noAnswer = summary.questions.find((q) => q.id === "q-none");
    expect(noAnswer?.outcome).toBe("not_available");
    expect(noAnswer?.answer).toBe(FALLBACK_REPLY);
    expect(noAnswer?.citations).toEqual([]);
    expect(noAnswer?.scores.fallbackCorrect).toBe(true);
  }, 20_000);

  it("stops before generation on low similarity (0 calls with rewrite off; 1 rewrite + 0 generate with rewrite on)", async () => {
    let generated = 0;
    const orthogonalEmbedder: Embedder = {
      async embed(texts, task) {
        return texts.map(() => (task === "document" ? [1, 0] : [0, 1]));
      },
    };
    const offSummary = await runEvaluation(
      chunks.slice(0, 1),
      [{ id: "off", question: "Completely unrelated topic", gold: null }],
      {
        embedder: orthogonalEmbedder,
        rewrite: false,
        languageModel: {
          async generate() {
            generated += 1;
            return { text: "should never run", tokens: 1 };
          },
        },
      },
    );

    expect(offSummary.questions[0]?.top1VectorSimilarity).toBeLessThan(RELEVANCE_THRESHOLD);
    expect(offSummary.questions[0]?.outcome).toBe("not_available");
    expect(offSummary.questions[0]?.answer).toBe(FALLBACK_REPLY);
    expect(offSummary.questions[0]?.modelCalls).toBe(0);
    expect(generated).toBe(0);

    const onSummary = await runEvaluation(
      chunks.slice(0, 1),
      [{ id: "off", question: "Completely unrelated topic", gold: null }],
      {
        embedder: orthogonalEmbedder,
        languageModel: {
          async generate() {
            return { text: "Rewritten unrelated question?", tokens: 8 };
          },
        },
      },
    );

    expect(onSummary.questions[0]?.outcome).toBe("not_available");
    expect(onSummary.questions[0]?.answer).toBe(FALLBACK_REPLY);
    expect(onSummary.questions[0]?.rewriteModelCalls).toBe(1);
    expect(onSummary.questions[0]?.generateModelCalls).toBe(0);
  }, 20_000);

  it("validates the committed synthetic informal-questions.jsonl against public-chunks.jsonl (#416)", () => {
    const exampleDir = resolve(import.meta.dirname, "example");
    const pubChunks = parseJsonl(
      readFileSync(resolve(exampleDir, "public-chunks.jsonl"), "utf8"),
      evalChunkRowSchema,
      "public-chunks.jsonl",
    );
    const informalQuestions = parseJsonl(
      readFileSync(resolve(exampleDir, "informal-questions.jsonl"), "utf8"),
      evalQuestionRowSchema,
      "informal-questions.jsonl",
    );
    expect(informalQuestions).toHaveLength(10);
    expect(() => checkEvalInputs(pubChunks, informalQuestions)).not.toThrow();
  });

  it("forwards follow-up history, counts rewrite vs generate model calls, and honors rewrite: false", async () => {
    const rewriteAwareModel: LanguageModel = {
      async generate({ system, prompt }) {
        if (system.includes("Rewrite the last question")) {
          return { text: "What is the club membership fee per semester?", tokens: 12 };
        }
        return extractiveFakeLanguageModel.generate({ system, prompt });
      },
    };
    const followUpQuestions: EvalQuestionRow[] = [
      {
        id: "f-1",
        question: "How much is it per semester?",
        history: [
          { role: "user", text: "Tell me about the club membership fee." },
          { role: "assistant", text: "Members pay each semester." },
        ],
        gold: { documentName: "handbook.pdf", page: 2 },
        expectedFacts: ["50,000 VND"],
      },
    ];

    const withRewrite = await runEvaluation(chunks, followUpQuestions, {
      embedder: fakeWordEmbedder,
      languageModel: rewriteAwareModel,
    });
    expect(withRewrite.rewriteEnabled).toBe(true);
    expect(withRewrite.rewriteStats.rewrittenCount).toBe(1);
    expect(withRewrite.rewriteStats.rewriteModelCalls).toBe(1);
    expect(withRewrite.rewriteStats.generateModelCalls).toBe(1);
    expect(withRewrite.rewriteStats.totalModelCalls).toBe(2);
    expect(withRewrite.questions[0]?.rewritten).toBe(true);
    expect(withRewrite.questions[0]?.rewrittenQuestion).toBe(
      "What is the club membership fee per semester?",
    );
    expect(withRewrite.questions[0]?.firstHitRank).toBe(1);
    expect(withRewrite.questions[0]?.scores.answerCorrect).toBe(true);

    const withoutRewrite = await runEvaluation(chunks, followUpQuestions, {
      embedder: fakeWordEmbedder,
      languageModel: rewriteAwareModel,
      rewrite: false,
    });
    expect(withoutRewrite.rewriteEnabled).toBe(false);
    expect(withoutRewrite.rewriteStats.rewrittenCount).toBe(0);
    expect(withoutRewrite.rewriteStats.rewriteModelCalls).toBe(0);
    expect(withoutRewrite.questions[0]?.rewritten).toBe(false);
    expect(withoutRewrite.questions[0]?.rewrittenQuestion).toBeNull();
    expect(withoutRewrite.questions[0]?.modelCalls).toBeLessThanOrEqual(1);
  }, 20_000);

  it("runs the bilingual search of the live chat on a real BM25 query", async () => {
    let rewrites = 0;
    const summary = await runEvaluation(chunks, questions, {
      embedder: fakeWordEmbedder,
      languageModel: extractiveFakeLanguageModel,
      bilingual: {
        queryRewriter: {
          async generate() {
            rewrites += 1;
            return { text: "not json", tokens: 0 };
          },
        },
        expansionEmbedder: fakeWordEmbedder,
        translate: async (question) => question,
      },
    });
    expect(summary.questions.some((q) => q.keywordResultCount > 0)).toBe(true);
    expect(summary.questions.some((q) => q.firstHitRank === 1)).toBe(true);
    expect(summary.questions.reduce((sum, q) => sum + q.rewriteModelCalls, 0)).toBe(rewrites);
  });

  it("guards expected createRagSteps names so --no-rewrite and call tracking cannot silently miss a renamed step", () => {
    const steps = createRagSteps({
      embedder: fakeWordEmbedder,
      getSearchRepository: () => {
        throw new Error("unused");
      },
      languageModel: extractiveFakeLanguageModel,
    });
    const names = steps.map((step) => step.name);
    expect(names).toContain(REWRITE_STEP_NAME);
    expect(names).toContain(GENERATE_STEP_NAME);
    expect(() => assertExpectedRagSteps(steps)).not.toThrow();
    expect(() =>
      assertExpectedRagSteps(steps.filter((step) => step.name !== REWRITE_STEP_NAME)),
    ).toThrow(`Expected RAG step "${REWRITE_STEP_NAME}"`);
  });

  it("promotes a specific club email chunk above generic contact templates when rerank is enabled (#466)", async () => {
    const emailChunks: EvalChunkRow[] = [
      ...Array.from({ length: 13 }, (_, i) => ({
        chunkId: `tpl-${i + 1}`,
        documentName: `template-${i + 1}.docx`,
        section: "Contact Template",
        text: "Club email address club contact address club email club email address template blank",
      })),
      {
        chunkId: "handbook-email",
        documentName: "handbook.pdf",
        page: 1,
        text: "The official club email address is fintechclub.sgs@rmit.edu.vn for member inquiries and general questions.",
      },
    ];
    const emailQuestion: EvalQuestionRow[] = [
      {
        id: "email-01",
        question: "What is the club email address?",
        gold: { documentName: "handbook.pdf", page: 1 },
        expectedFacts: ["fintechclub.sgs@rmit.edu.vn"],
      },
    ];
    const emailPromotingReranker: Reranker = {
      async rerank(_query, passages) {
        return passages.map((passage, index) => ({
          index,
          score: passage.includes("fintechclub.sgs@rmit.edu.vn") ? 0.99 : 0.1,
        }));
      },
    };

    const withRerank = await runEvaluation(emailChunks, emailQuestion, {
      embedder: fakeWordEmbedder,
      languageModel: extractiveFakeLanguageModel,
      reranker: emailPromotingReranker,
      rerank: true,
    });
    expect(withRerank.rerankEnabled).toBe(true);
    expect(withRerank.rerankStats.rerankCalls).toBe(1);
    expect(withRerank.questions[0]?.rerankModelCalls).toBe(1);
    expect(withRerank.questions[0]?.firstHitRank).toBe(1);
    expect(withRerank.questions[0]?.scores.citationValid).toBe(true);

    const withoutRerank = await runEvaluation(emailChunks, emailQuestion, {
      embedder: fakeWordEmbedder,
      languageModel: extractiveFakeLanguageModel,
      reranker: emailPromotingReranker,
      rerank: false,
    });
    expect(withoutRerank.rerankEnabled).toBe(false);
    expect(withoutRerank.rerankStats.rerankCalls).toBe(0);
    expect(withoutRerank.questions[0]?.firstHitRank).toBeNull();
  }, 20_000);
});
