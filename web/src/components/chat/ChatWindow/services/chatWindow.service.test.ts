import { afterEach, describe, expect, it, vi } from "vitest";
import { ContractError, HttpError } from "@/utils/http";
import { BrokenStreamError, askQuestion, getConversation, sendRating } from "./chatWindow.service";

// Contract test of the service: what arrives is parsed, so an unknown field is dropped and a
// wrong type is rejected.

const reply = (body: unknown, status = 200) => {
  const fetchMock = vi.fn<typeof fetch>(async () =>
    status === 204 ? new Response(null, { status }) : Response.json(body, { status }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};
afterEach(() => vi.unstubAllGlobals());

const ANSWER = {
  text: "An answer.",
  citations: [],
  outcome: "answered",
  requestId: "req-1",
};
const ask = () =>
  askQuestion({ question: "Hi" }, { signal: new AbortController().signal, onText: () => {} });

/** A streamed reply cut into these network chunks, wherever they happen to fall. */
const streamed = (...chunks: Uint8Array[]) =>
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(
      async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              for (const chunk of chunks) controller.enqueue(chunk);
              controller.close();
            },
          }),
          { headers: { "Content-Type": "application/x-ndjson" } },
        ),
    ),
  );
const lines = (...events: object[]) =>
  new TextEncoder().encode(events.map((event) => `${JSON.stringify(event)}\n`).join(""));

const CASES = [
  ["askQuestion", ask, ANSWER, { outcome: "maybe" }],
  [
    "getConversation",
    () => getConversation("5d1f8e2a-3c4b-4a6d-9e7f-1a2b3c4d5e6f"),
    { id: "5d1f8e2a-3c4b-4a6d-9e7f-1a2b3c4d5e6f", title: "Saved", turns: [] },
    { turns: "none" },
  ],
] as const;

describe("chat service", () => {
  it.each(CASES)(
    "%s drops an unknown field and rejects a wrong type",
    async (_name, call, good, bad) => {
      reply({ ...good, secret: "never kept" });
      await expect(call()).resolves.not.toHaveProperty("secret");
      reply({ ...good, ...bad });
      await expect(call()).rejects.toBeInstanceOf(ContractError);
    },
  );

  it.each([
    ["sendRating", () => sendRating({ requestId: "req-1", rating: "up" }), "POST", "/api/ratings"],
  ] as const)(
    "%s calls its route, and only a 204 counts as done",
    async (_name, call, method, url) => {
      const fetchMock = reply(null, 204);
      await expect(call()).resolves.toBeNull();
      expect(fetchMock.mock.calls[0][0]).toBe(url);
      expect(fetchMock.mock.calls[0][1]?.method).toBe(method);
      reply({ error: "ai_unavailable" }, 503);
      await expect(call()).rejects.toBeInstanceOf(HttpError);
      reply({ unexpected: true });
      await expect(call()).rejects.toBeInstanceOf(ContractError);
    },
  );
});

describe("askQuestion with a streamed reply", () => {
  const askLive = async () => {
    const seen: string[] = [];
    const answer = askQuestion(
      { question: "Hi" },
      { signal: new AbortController().signal, onText: (soFar) => seen.push(soFar) },
    );
    return { seen, result: await answer.catch((error: unknown) => error) };
  };

  it("reports all the text so far at each delta, and returns the answer of done", async () => {
    streamed(
      lines(
        { type: "delta", text: "The fee" },
        { type: "delta", text: " is 100 [1]" },
        { type: "done", answer: { ...ANSWER, secret: "never kept" } },
      ),
    );
    const { seen, result } = await askLive();
    expect(seen).toEqual(["The fee", "The fee is 100 [1]"]);
    expect(result).toEqual(ANSWER);
  });

  it("reads lines and Vietnamese letters that are cut between two chunks", async () => {
    const bytes = lines({ type: "delta", text: "Hội phí" }, { type: "done", answer: ANSWER });
    streamed(...Array.from(bytes, (byte) => Uint8Array.of(byte)));
    const { seen, result } = await askLive();
    expect(seen).toEqual(["Hội phí"]);
    expect(result).toEqual(ANSWER);
  });

  it.each([
    ["ends without done", [{ type: "delta", text: "Half" }]],
    ["sends a line of the wrong shape", [{ type: "delta", text: "Half" }, { type: "delta" }]],
    [
      "sends a final answer of the wrong shape",
      [
        { type: "delta", text: "Half" },
        { type: "done", answer: { ...ANSWER, outcome: "maybe" } },
      ],
    ],
  ])("is broken when it %s", async (_name, events) => {
    streamed(lines(...events));
    const { seen, result } = await askLive();
    expect(seen).toEqual(["Half"]);
    expect(result).toBeInstanceOf(BrokenStreamError);
  });
});
