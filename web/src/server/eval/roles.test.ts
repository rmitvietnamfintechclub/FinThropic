import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fakeWordEmbedder } from "@/server/ai/adapters/fake";
import { englishTerms } from "@/server/ai/adapters/translate";
import type { EvalChunkRow, EvalQuestionRow } from "./inputs";
import {
  extractiveFakeLanguageModel,
  runEvaluation,
  type EvalProgress,
  type EvalQuestionResult,
} from "./runner";
import { createSqlEvalSearchRepository, type EvalSearchRepository } from "./sqlSearch";

// Each run starts its own Postgres.
vi.setConfig({ testTimeout: 30_000 });

const SHARED = "The spring workshop budget is 500 dollars.";
const uuid = (end: string) => `00000000-0000-4000-8000-${end.padStart(12, "0")}`;
const doc = (end: string, accessLevel: "member" | "ebmb", text: string): EvalChunkRow => ({
  chunkId: uuid(end),
  documentId: uuid(`d${end}`),
  documentName: "Same name.docx",
  accessLevel,
  text,
});
// The closed copy has the lower id, so a wrong filter would return it to a member.
const chunks: EvalChunkRow[] = [
  doc("1", "ebmb", SHARED),
  doc("2", "member", SHARED),
  doc("3", "ebmb", "The secret workshop interview score is 91 points."),
  { chunkId: uuid("4"), documentName: "No level.docx", text: "A workshop note with no level." },
];
const bilingual = {
  queryRewriter: extractiveFakeLanguageModel,
  expansionEmbedder: fakeWordEmbedder,
  translate: async (question: string) => englishTerms(question),
};
const deps = {
  embedder: fakeWordEmbedder,
  languageModel: extractiveFakeLanguageModel,
  bilingual,
};
const secret = (id: string, audience?: "member" | "ebmb"): EvalQuestionRow => ({
  id,
  question: "secret workshop interview score points?",
  gold: null,
  ...(audience ? { audience } : {}),
});

describe("search with the rights of one level", () => {
  let repository: EvalSearchRepository;
  const vectorOf = async (text: string) => (await fakeWordEmbedder.embed([text], "query"))[0];

  beforeAll(async () => {
    const vectors = await fakeWordEmbedder.embed(
      chunks.map((chunk) => chunk.text),
      "document",
    );
    repository = await createSqlEvalSearchRepository(chunks, vectors);
    await repository.useBilingual();
  }, 20_000);
  afterAll(() => repository.close());

  it.each(["vector", "bm25", "keyword"] as const)("%s search hides EBMB passages", async (kind) => {
    const search = async (level: "member" | "ebmb") => {
      const allowed = repository.forLevel(level);
      if (kind === "vector") return allowed.searchVector(await vectorOf("workshop"), 10);
      if (kind === "keyword") return allowed.searchKeyword("workshop", 10);
      return (await allowed.searchBm25("workshop", "", 10)).english;
    };
    const ids = async (level: "member" | "ebmb") =>
      (await search(level)).map(({ chunkId }) => chunkId).sort();

    expect(await ids("member")).toEqual([uuid("2")]);
    expect(await ids("ebmb")).toEqual(
      kind === "keyword"
        ? [uuid("1"), uuid("2"), uuid("3"), uuid("4")]
        : [uuid("1"), uuid("3"), uuid("4")],
    );
  });

  it("refuses a document with chunks of two levels", async () => {
    const mixed = [doc("5", "member", "Open."), doc("6", "ebmb", "Closed.")].map((chunk) => ({
      ...chunk,
      documentId: uuid("d5"),
    }));
    await expect(createSqlEvalSearchRepository(mixed, [[1], [1]])).rejects.toThrow("two access");
  });

  it("treats passages with one stored fingerprint as copies", async () => {
    const copies = ["7", "8"].map((end) => ({
      ...doc(end, "member", `Workshop text ${end}.`),
      textHash: "same",
    }));
    const vectors = await fakeWordEmbedder.embed(
      copies.map(({ text }) => text),
      "document",
    );
    const own = await createSqlEvalSearchRepository(copies, vectors);
    await own.useBilingual();
    const found = await own.forLevel("member").searchVector(await vectorOf("workshop"), 10);
    expect(found.map(({ chunkId }) => chunkId)).toEqual([uuid("7")]);
    await own.close();
  });

  it("keeps two documents with one name apart", async () => {
    const [found] = await repository.forLevel("member").searchVector(await vectorOf(SHARED), 1);
    expect(found).toMatchObject({ documentId: uuid("d2"), documentName: "Same name.docx" });
  });
});

describe("evaluation by role", () => {
  it("asks each question with its own rights, and as EBMB without an audience", async () => {
    const { questions } = await runEvaluation(
      chunks,
      [secret("member", "member"), secret("ebmb", "ebmb"), secret("none")],
      deps,
    );
    const levels = (id: string) =>
      questions.find((question) => question.id === id)?.retrievedChunks.map((c) => c.accessLevel);
    expect(levels("member")).toEqual(["member"]);
    expect(levels("ebmb")).toContain("ebmb");
    expect(levels("none")).toContain("ebmb");
  });

  it("uses the stored vectors and embeds no chunk again", async () => {
    const [vectors, tasks] = [
      await fakeWordEmbedder.embed(
        chunks.map((chunk) => chunk.text),
        "document",
      ),
      [] as string[],
    ];
    const stored = chunks.map((chunk, i) => ({ ...chunk, embedding: vectors[i] }));
    const embedder: typeof fakeWordEmbedder = {
      embed(texts, task) {
        tasks.push(task);
        return fakeWordEmbedder.embed(texts, task);
      },
    };
    await runEvaluation(stored, [secret("q")], { ...deps, embedder });
    expect(new Set(tasks)).toEqual(new Set(["query"]));

    const bare = { ...stored[0], embedding: undefined };
    await expect(
      runEvaluation([bare, ...stored.slice(1)], [secret("q")], { ...deps, embedder }),
    ).rejects.toThrow("only 3 of 4 chunks have a stored vector");
  });
});

describe("a run that can stop and continue", () => {
  const progressOf = (overrides: Partial<EvalProgress> = {}) => {
    const saved: EvalQuestionResult[] = [];
    const progress: EvalProgress = {
      finished: new Map(),
      begin: () => {},
      save: (result) => saved.push(result),
      stopReason: () => null,
      ...overrides,
    };
    return { saved, progress };
  };
  const broken = {
    generate: async () => {
      throw new Error("provider down");
    },
  };
  const ask = Array.from({ length: 8 }, (_, i) => secret(`q${i}`));

  it("does not ask a finished question again", async () => {
    const first = progressOf();
    await runEvaluation(chunks, ask.slice(0, 1), { ...deps, progress: first.progress });
    const second = progressOf({ finished: new Map([["q0", first.saved[0]]]) });
    const summary = await runEvaluation(chunks, ask.slice(0, 2), {
      ...deps,
      progress: second.progress,
    });
    expect(second.saved.map(({ id }) => id)).toEqual(["q1"]);
    expect(summary.questionCount).toBe(2);
  });

  it("throws away the answer of the question that hit the budget", async () => {
    let asked = 0;
    const { saved, progress } = progressOf({
      begin: () => void (asked += 1),
      stopReason: () => (asked === 2 ? "budget" : null),
    });
    const summary = await runEvaluation(chunks, ask, { ...deps, progress });
    expect(summary.stopped).toBe("budget");
    expect(saved.map(({ id }) => id)).toEqual(["q0"]);
  });

  it("counts a failed question outside the scores and stops after five in a row", async () => {
    const { saved, progress } = progressOf();
    const summary = await runEvaluation(chunks, ask, {
      ...deps,
      languageModel: broken,
      progress,
    });
    expect(saved).toEqual([]);
    expect(summary.failures).toHaveLength(5);
    expect(summary.stopped).toBe("5 questions failed in a row");
    await expect(runEvaluation(chunks, ask, { ...deps, languageModel: broken })).rejects.toThrow();
  });
});
