import { describe, expect, it } from "vitest";
import type { LanguageModel } from "@/server/ai/ports";
import type { BilingualSearchRepository, ChunkMatch } from "@/server/modules/documents";
import { createBilingualSteps, runPipeline } from "./pipeline";
import { wantsOlderVersions } from "./versions";

const asks = (question: string, before: string[] = []) =>
  wantsOlderVersions({ question, history: before.map((text) => ({ role: "user", text })) });

describe("wantsOlderVersions", () => {
  it.each([
    "What did the 2024 guideline say about budgets?",
    "Quy định năm 2024 về ngân sách là gì?",
    "What was the deadline in the previous version?",
    "Quy định cũ về ngân sách là gì?",
    "truoc day nop bao cao trong bao lau?",
    "What was the membership fee last year?",
    "rules for 2024-2025",
  ])("is true for %j", (question) => {
    expect(asks(question)).toBe(true);
  });

  it.each([
    "How early must a budget request go in?",
    "Do we send the report two weeks before the event?",
    "Withdrawals above 2,000,000 VND need what?",
    "rut 2000000 dong can bao ai?",
    "Can club money be used for uniforms?",
    "Quy định cụ thể về ngân sách là gì?",
    "Phải nộp đơn trước bao nhiêu ngày?",
  ])("is false for %j", (question) => {
    expect(asks(question)).toBe(false);
  });

  it("follows the question just before, for a follow-up, but no further back", () => {
    expect(asks("and how much?", ["What did the 2024 guideline say?"])).toBe(true);
    expect(asks("and how much?", ["What did the 2024 guideline say?", "Who is CFO?"])).toBe(false);
  });
});

// "Done when" of #135: with a 2024 and a 2025 guideline the answer cites 2025 and says so. The search
// is a fake that follows the rule the database test proves (17_document_versions.test.sql).
describe("a 2024 and a 2025 guideline", () => {
  const passage = (id: string, version: string, text: string): ChunkMatch => ({
    chunkId: id,
    documentId: id,
    documentName: `Guideline ${version}.pdf`,
    text,
    page: 1,
    version,
    score: 0.9,
  });
  const old = passage("c2024", "2024", "Requests go in one week before.");
  const current = passage("c2025", "2025", "Requests go in two weeks before.");

  async function answer(question: string) {
    const prompts: string[] = [];
    const model: LanguageModel = {
      async generate({ prompt }) {
        prompts.push(prompt);
        return { text: "Two weeks before, in the 2025 guideline [1].", tokens: 1 };
      },
    };
    const repository = (includeOld: boolean): BilingualSearchRepository => ({
      searchVector: async () => (includeOld ? [current, old] : [current]),
      searchKeyword: async () => [],
      searchBm25: async () => ({ english: [], original: [] }),
    });
    const embedder = { embed: async () => [[1]] };
    const result = await runPipeline(
      {
        question,
        history: [],
        session: { userId: "u1", role: "member", accessToken: "tok" },
      },
      createBilingualSteps({
        embedder,
        expansionEmbedder: embedder,
        queryRewriter: model,
        getSearchRepository: (ctx) => repository(wantsOlderVersions(ctx)),
        translate: async (text) => text,
        languageModel: model,
      }),
    );
    return { result, prompt: prompts.at(-1) ?? "" };
  }

  it("answers from 2025 only, and the citation shows the year", async () => {
    const { result, prompt } = await answer("How early must a budget request go in?");
    expect(prompt).toContain('date="2025"');
    expect(prompt).not.toContain('date="2024"');
    expect(result.citations).toEqual([
      expect.objectContaining({ chunkId: "c2025", label: "page 1, version 2025" }),
    ]);
  });

  it("gives the model both, each with its year, when the question names 2024", async () => {
    const { prompt } = await answer(
      "How early must a budget request go in, by the 2024 guideline?",
    );
    expect(prompt).toContain('date="2024"');
    expect(prompt).toContain('date="2025"');
  });
});
