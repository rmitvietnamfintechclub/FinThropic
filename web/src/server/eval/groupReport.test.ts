import { describe, expect, it } from "vitest";
import { FALLBACK_REPLY } from "@/server/modules/chat";
import { formatGroupReport, scoreGroups, type GroupedQuestion } from "./groupReport";

const answered: GroupedQuestion = {
  id: "a",
  gold: { documentName: "Budget.xlsx", row: 2 },
  audience: "member",
  language: "vi",
  category: "spreadsheet",
  tags: ["first_set"],
  answerable: true,
  outcome: "answered",
  answer: "It is 50 dollars [1].",
  expectedAnswer: "50 dollars",
  expectedFacts: ["50 dollars"],
  firstHitRank: 1,
  top1VectorSimilarity: 0.8,
  keywordResultCount: 1,
  retrievedChunks: [{ chunkId: "c", matchesGold: true }],
  citations: [{ number: 1, chunkId: "c", matchesGold: true }],
};
const refused: GroupedQuestion = {
  ...answered,
  id: "b",
  gold: null,
  audience: undefined,
  category: "unanswerable",
  answerable: false,
  outcome: "not_available",
  answer: FALLBACK_REPLY,
  citations: [],
};

describe("score per group", () => {
  it("scores a question in each of its groups", () => {
    const scores = scoreGroups([answered, refused]);
    const passed = (total: number) => ({ total, passed: total, failed: 0, toRead: 0 });
    expect(scores).toMatchObject({
      all: passed(2),
      "tag: first_set": passed(2),
      "audience: member": passed(1),
      "audience: ebmb": passed(1),
      "document type: xlsx": passed(1),
      "document type: no document": passed(1),
    });
    expect(formatGroupReport([answered])).toContain("| language: vi | 1 | 1 | 0 | 0 |");
  });

  it.each<[string, Partial<GroupedQuestion>, string]>([
    ["a wrong value", { answer: "It is 70 dollars [1]." }, "failed"],
    ["a refusal of an answerable question", { outcome: "not_available" }, "failed"],
    ["no expected facts", { expectedFacts: [] }, "toRead"],
    ["a question judged by hand", { tags: ["read_by_hand"] }, "toRead"],
    ["a hand verdict of wrong", { tags: ["read_by_hand"], manualCorrect: false }, "failed"],
    ["a hand verdict of right", { tags: ["read_by_hand"], manualCorrect: true }, "passed"],
  ])("%s", (_name, change, verdict) => {
    expect(scoreGroups([{ ...answered, ...change }]).all).toMatchObject({ [verdict]: 1 });
  });
});
