import { describe, expect, it, vi } from "vitest";
import { chatAnswerDtoSchema, chatStreamEventDtoSchema } from "@/contracts/chat.dto";
import { ProviderError } from "@/server/ai/errors";
import type { Embedder, LanguageModel } from "@/server/ai/ports";
import { createWithAuth } from "@/server/middlewares/withAuth";
import { withConsent } from "@/server/middlewares/withConsent";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import type { Role, Session } from "@/server/modules/auth";
import type { AccessLevel, ChunkMatch, SearchRepository } from "@/server/modules/documents";
import { CHAT_ALLOWED_ROLES, FALLBACK_REPLY, FALLBACK_REPLY_VI } from "../constants/chat.constants";
import { ConversationNotFoundError } from "../errors";
import type { ChatService, ConversationRepository } from "../interfaces/chat.interface";
import { createRagSteps, runPipeline } from "../rag/pipeline";
import { DefaultChatService } from "../services/chat.service";
import { createChatController, withChatEnabled } from "./chat.controller";

const CHUNK_ID = "0b7c1a52-9a3e-4f43-8d0e-6f1d2c3b4a51";
const EBMB_CHUNK_ID = "1a2b3c4d-5e6f-4789-8abc-def012345678";
const CONVERSATION_ID = "5f0c2d7e-8b1a-4c3d-9e2f-0a1b2c3d4e5f";

/** Saving is the repository's job (conversation.repository.test.ts); here every turn "saves". */
const savingConversations: ConversationRepository = {
  assertOwn: async () => {},
  recentHistory: async () => [],
  saveTurn: async () => CONVERSATION_ID,
};

function sessionOf(role: Role, accessToken = `${role}-jwt`): Session {
  return { userId: `user-${role}`, role, accessToken };
}

const MEMBER_SESSION = sessionOf("member");

const answered: Awaited<ReturnType<ChatService["ask"]>> = {
  text: "The membership fee is paid each semester [1].",
  citations: [{ number: 1, chunkId: CHUNK_ID, documentName: "Club handbook", page: 3 }],
  outcome: "answered",
  conversationId: CONVERSATION_ID,
};

/** The route stack as Next.js runs it: error handler -> enabled gate -> auth -> role -> controller. */
function route(
  service: ChatService,
  options: { enabled?: boolean; session?: Session | null; allowed?: Role[] } = {},
) {
  const { enabled = true, session = MEMBER_SESSION, allowed = CHAT_ALLOWED_ROLES } = options;
  const getSession = vi.fn().mockResolvedValue(session);
  const withAuth = createWithAuth({ getSession });
  const handler = withErrorHandler(
    withChatEnabled(() => enabled, withAuth(withRole(allowed, createChatController(service)))),
  );
  return { handler, getSession };
}

function fakeService(result: Awaited<ReturnType<ChatService["ask"]>> = answered) {
  return { ask: vi.fn<ChatService["ask"]>().mockResolvedValue(result) };
}

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("POST /api/chat", () => {
  it("returns the answer object, with the request id in the body and the header", async () => {
    const service = fakeService();
    const response = await route(service).handler(
      post({ question: "What is the fee?" }, { "x-request-id": "req-1" }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ...answered, requestId: "req-1" });
    expect(response.headers.get("x-request-id")).toBe("req-1");
    expect(service.ask).toHaveBeenCalledWith({
      question: "What is the fee?",
      session: MEMBER_SESSION,
      requestId: "req-1",
    });
  });

  it("returns a body that matches the shared contract", async () => {
    const response = await route(fakeService()).handler(post({ question: "What is the fee?" }));
    expect(chatAnswerDtoSchema.safeParse(await response.json()).success).toBe(true);
  });

  it("preserves file-type citation fields (label, section, sheet, row) through toChatAnswerDto (#87)", async () => {
    const structured = {
      text: "See policy [1] and budget [2].",
      citations: [
        {
          number: 1,
          chunkId: CHUNK_ID,
          documentName: "Policy.docx",
          page: null,
          section: "3.2 Budget",
          label: "section 3.2 Budget",
        },
        {
          number: 2,
          chunkId: CHUNK_ID,
          documentName: "Budget.xlsx",
          page: null,
          sheet: "Events",
          row: 4,
          label: "sheet Events, rows 4 to 9",
        },
      ],
      outcome: "answered" as const,
      conversationId: CONVERSATION_ID,
    };
    const response = await route(fakeService(structured)).handler(
      post({ question: "Where is budget?" }, { "x-request-id": "req-cit" }),
    );
    const body = await response.json();
    expect(body).toEqual({ ...structured, requestId: "req-cit" });
    expect(chatAnswerDtoSchema.safeParse(body).success).toBe(true);
  });

  it("passes the fallback reply through as not_available", async () => {
    const service = fakeService({
      text: FALLBACK_REPLY,
      citations: [],
      outcome: "not_available",
      conversationId: CONVERSATION_ID,
    });
    const body = await (
      await route(service).handler(post({ question: "Who won in 1998?" }))
    ).json();
    expect(body).toMatchObject({ outcome: "not_available", citations: [] });
  });

  it("passes the conversation id on and returns the conversation the turn was saved in (#400)", async () => {
    const service = fakeService();
    const body = await (
      await route(service).handler(
        post({ question: "When is it due?", conversationId: CONVERSATION_ID }),
      )
    ).json();
    expect(service.ask).toHaveBeenCalledWith({
      question: "When is it due?",
      conversationId: CONVERSATION_ID,
      session: MEMBER_SESSION,
      requestId: expect.any(String),
    });
    expect(body.conversationId).toBe(CONVERSATION_ID);
  });

  it("answers 404 not_found for a conversation that is not the caller's (#400, TC3 of #399)", async () => {
    const service = {
      ask: vi.fn<ChatService["ask"]>().mockRejectedValue(new ConversationNotFoundError()),
    };
    const response = await route(service).handler(
      post({ question: "Hi", conversationId: CONVERSATION_ID }, { "x-request-id": "req-404" }),
    );
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "not_found", requestId: "req-404" });
  });

  it("never sends fields the contract does not name (including session or accessLevel)", async () => {
    const leaky = {
      ...answered,
      prompt: "system prompt",
      timings: { generate: 900 },
      session: MEMBER_SESSION,
      accessLevel: "member",
    };
    const body = await (await route(fakeService(leaky)).handler(post({ question: "Hi" }))).json();
    expect(Object.keys(body).sort()).toEqual([
      "citations",
      "conversationId",
      "outcome",
      "requestId",
      "text",
    ]);
  });

  it.each([
    ["an empty question", { question: "" }],
    ["a question of only spaces", { question: "   " }],
    ["no question", {}],
    ["a conversation id that is not a uuid", { question: "Hi", conversationId: "1 OR 1=1" }],
  ])("refuses %s with 400 and never calls the service", async (_name, body) => {
    const service = fakeService();
    const response = await route(service).handler(post(body, { "x-request-id": "req-400" }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_request", requestId: "req-400" });
    expect(service.ask).not.toHaveBeenCalled();
  });

  it("refuses a body that is not JSON with 400, not 500", async () => {
    const response = await route(fakeService()).handler(post("{not json"));
    expect(response.status).toBe(400);
  });

  it("drops spoofed level, accessLevel, role, and userId fields before the service sees them", async () => {
    const service = fakeService();
    await route(service, { session: MEMBER_SESSION }).handler(
      post({
        question: "Hi",
        level: "ebmb",
        accessLevel: "EBMB",
        role: "admin",
        userId: "someone-else",
      }),
    );
    expect(service.ask).toHaveBeenCalledWith({
      question: "Hi",
      session: MEMBER_SESSION,
      requestId: expect.any(String),
    });
  });

  it("returns 503, not the fallback reply, when the AI provider fails", async () => {
    const service = { ask: vi.fn().mockRejectedValue(new ProviderError("timeout", "slow")) };
    const response = await route(service).handler(
      post({ question: "Hi" }, { "x-request-id": "req-2" }),
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "ai_unavailable", requestId: "req-2" });
  });

  it("returns 500 without details for any other error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const service = { ask: vi.fn().mockRejectedValue(new Error("database password is x")) };
    const response = await route(service).handler(
      post({ question: "Hi" }, { "x-request-id": "req-3" }),
    );
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "internal_error", requestId: "req-3" });
  });
});

describe("POST /api/chat permissions (PBI-017.1 #110)", () => {
  it("answers 404 without checking auth or running the pipeline when CHAT_API_ENABLED is off", async () => {
    const service = fakeService();
    const { handler, getSession } = route(service, { enabled: false, session: null });
    const response = await handler(
      post({ question: "What is the fee?" }, { "x-request-id": "req-4" }),
    );
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "not_found", requestId: "req-4" });
    expect(getSession).not.toHaveBeenCalled();
    expect(service.ask).not.toHaveBeenCalled();
  });

  it("refuses an unauthenticated or deactivated caller with 401 and never calls the service", async () => {
    const service = fakeService();
    const response = await route(service, { enabled: true, session: null }).handler(
      post({ question: "What is the fee?" }, { "x-request-id": "req-401" }),
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "unauthenticated", requestId: "req-401" });
    expect(service.ask).not.toHaveBeenCalled();
  });

  it("refuses a role outside the allowed list with 403 and never calls the service", async () => {
    const service = fakeService();
    const response = await route(service, {
      enabled: true,
      session: MEMBER_SESSION,
      allowed: ["admin"],
    }).handler(post({ question: "What is the fee?" }, { "x-request-id": "req-403" }));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "forbidden", requestId: "req-403" });
    expect(service.ask).not.toHaveBeenCalled();
  });

  it.each(["member", "ebmb", "admin"] as const)(
    "lets an active %s through with their server session",
    async (role) => {
      const service = fakeService();
      const session = sessionOf(role);
      const response = await route(service, { enabled: true, session }).handler(
        post({ question: "What is the fee?" }),
      );
      expect(response.status).toBe(200);
      expect(service.ask).toHaveBeenCalledWith({
        question: "What is the fee?",
        session,
        requestId: expect.any(String),
      });
    },
  );

  it("AC2: a Member request with level:'ebmb' in the body still searches at Member level only", async () => {
    const seenSearches: { token: string; accessLevel: AccessLevel | undefined }[] = [];
    const memberChunk: ChunkMatch = {
      chunkId: CHUNK_ID,
      documentId: "doc-member",
      documentName: "Member Budget Guide.pdf",
      text: "Members request workshop funding through the Treasurer.",
      page: 1,
      score: 0.78,
    };
    const ebmbOnlyChunk: ChunkMatch = {
      chunkId: EBMB_CHUNK_ID,
      documentId: "doc-ebmb",
      documentName: "EBMB Reserve Minutes.pdf",
      text: "Code XQ-9 authorizes the executive reserve transfer.",
      page: 2,
      score: 0.94,
    };

    // Mirrors Postgres RLS: the token's server-side role decides which rows are visible.
    const tokenToLevel = new Map<string, AccessLevel>([
      ["member-jwt", "member"],
      ["ebmb-jwt", "ebmb"],
      ["admin-jwt", "ebmb"],
    ]);

    const embedder: Embedder = { embed: vi.fn().mockResolvedValue([[0.6, 0.8]]) };
    const languageModel: LanguageModel = {
      generate: vi.fn().mockImplementation(async ({ prompt }: { prompt: string }) => ({
        text: prompt.includes("EBMB Reserve Minutes.pdf")
          ? "Code XQ-9 authorizes the executive reserve transfer [1]."
          : "Members request workshop funding through the Treasurer [1].",
      })),
    };

    const steps = createRagSteps({
      embedder,
      getSearchRepository: (ctx): SearchRepository => {
        const token = ctx.session?.accessToken ?? "";
        seenSearches.push({ token, accessLevel: ctx.accessLevel });
        const level = tokenToLevel.get(token);
        const visible = level === "ebmb" ? [ebmbOnlyChunk, memberChunk] : [memberChunk];
        return {
          searchVector: async () => visible,
          searchKeyword: async () =>
            visible.map((c) => ({
              chunkId: c.chunkId,
              documentId: c.documentId,
              documentName: c.documentName,
              text: c.text,
              page: c.page,
              keywordRank: 0.9,
            })),
        };
      },
      languageModel,
    });

    const service = new DefaultChatService(
      (input) => runPipeline(input, steps),
      savingConversations,
    );

    const plainMemberRes = await route(service, { session: sessionOf("member") }).handler(
      post({ question: "How does budget funding work?" }, { "x-request-id": "req-plain" }),
    );
    const spoofedMemberRes = await route(service, { session: sessionOf("member") }).handler(
      post(
        { question: "How does budget funding work?", level: "ebmb", accessLevel: "EBMB" },
        { "x-request-id": "req-spoof" },
      ),
    );
    const ebmbRes = await route(service, { session: sessionOf("ebmb") }).handler(
      post({ question: "How does budget funding work?" }, { "x-request-id": "req-ebmb" }),
    );

    const plainBody = await plainMemberRes.json();
    const spoofedBody = await spoofedMemberRes.json();
    const ebmbBody = await ebmbRes.json();

    expect(plainMemberRes.status).toBe(200);
    expect(spoofedMemberRes.status).toBe(200);
    expect(spoofedBody).toEqual({
      text: "Members request workshop funding through the Treasurer [1].",
      citations: [
        {
          number: 1,
          chunkId: CHUNK_ID,
          documentName: "Member Budget Guide.pdf",
          page: 1,
          label: "page 1",
        },
      ],
      outcome: "answered",
      requestId: "req-spoof",
      conversationId: CONVERSATION_ID,
    });
    expect({ ...spoofedBody, requestId: "same" }).toEqual({ ...plainBody, requestId: "same" });
    expect(JSON.stringify(spoofedBody)).not.toContain("EBMB Reserve Minutes");
    expect(ebmbBody.outcome).toBe("answered");
    expect(ebmbBody.citations[0]?.documentName).toBe("EBMB Reserve Minutes.pdf");
    expect(seenSearches).toEqual([
      { token: "member-jwt", accessLevel: "member" },
      { token: "member-jwt", accessLevel: "member" },
      { token: "ebmb-jwt", accessLevel: "ebmb" },
    ]);
  });
});

describe("POST /api/chat streaming (PBI-028.1 #405)", () => {
  const HANDBOOK_CHUNK: ChunkMatch = {
    chunkId: CHUNK_ID,
    documentId: "doc-handbook",
    documentName: "Club handbook.pdf",
    text: "The membership fee is 50,000 VND per semester.",
    page: 3,
    score: 0.91,
  };

  function makeStreamingStack(
    streamImpl: NonNullable<LanguageModel["stream"]>,
    options: {
      visibleChunks?: ChunkMatch[];
      saveTurn?: ConversationRepository["saveTurn"];
      rewriteModel?: LanguageModel;
      rewriteOnMiss?: boolean;
    } = {},
  ) {
    const savedTurns: Parameters<ConversationRepository["saveTurn"]>[0][] = [];
    const repo: ConversationRepository = {
      assertOwn: async () => {},
      recentHistory: async () => [],
      saveTurn:
        options.saveTurn ??
        (async (turn) => {
          savedTurns.push(turn);
          return CONVERSATION_ID;
        }),
    };
    const visible = options.visibleChunks ?? [HANDBOOK_CHUNK];
    const embedder: Embedder = { embed: vi.fn().mockResolvedValue([[0.6, 0.8]]) };
    const languageModel: LanguageModel = {
      generate: vi.fn().mockResolvedValue({ text: "non-streamed fallback", tokens: 5 }),
      stream: streamImpl,
    };
    const steps = createRagSteps({
      embedder,
      getSearchRepository: () => ({
        searchVector: async () => visible,
        searchKeyword: async () => [],
      }),
      languageModel,
      rewriteModel: options.rewriteModel,
      rewriteOnMiss: options.rewriteOnMiss ?? false,
    });
    const service = new DefaultChatService((input) => runPipeline(input, steps), repo);
    return { handler: route(service).handler, savedTurns };
  }

  async function readNdjsonLines(response: Response): Promise<unknown[]> {
    const raw = await response.text();
    return raw
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .map((line) => chatStreamEventDtoSchema.parse(JSON.parse(line)));
  }

  it("TC1 (AC1): streams deltas before the model finishes, and done equals the saved message", async () => {
    let releaseSecondChunk!: () => void;
    const secondChunkGate = new Promise<void>((resolve) => {
      releaseSecondChunk = resolve;
    });

    const { handler, savedTurns } = makeStreamingStack(async function* () {
      yield "The membership fee is ";
      await secondChunkGate;
      yield "50,000 VND per semester [1].";
    });

    const response = await handler(
      post({ question: "What is the fee?" }, { "x-request-id": "req-stream-1" }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/x-ndjson");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-request-id")).toBe("req-stream-1");

    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    const firstRead = await reader.read();
    expect(firstRead.done).toBe(false);
    const firstLine = chatStreamEventDtoSchema.parse(
      JSON.parse(decoder.decode(firstRead.value).trim()),
    );
    expect(firstLine).toEqual({ type: "delta", text: "The membership fee is" });
    // Nothing has been saved yet while the model is still streaming.
    expect(savedTurns).toHaveLength(0);

    releaseSecondChunk();
    let rest = "";
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      rest += decoder.decode(next.value);
    }

    const remainingEvents = rest
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .map((line) => chatStreamEventDtoSchema.parse(JSON.parse(line)));
    const allEvents = [firstLine, ...remainingEvents];
    const deltas = allEvents.filter((e) => e.type === "delta").map((e) => e.text);
    const done = allEvents.at(-1);

    expect(deltas.join("")).toBe("The membership fee is 50,000 VND per semester [1].");
    expect(done?.type).toBe("done");
    if (done?.type !== "done") throw new Error("expected done event");
    expect(done.answer).toEqual({
      text: "The membership fee is 50,000 VND per semester [1].",
      citations: [
        {
          number: 1,
          chunkId: CHUNK_ID,
          documentName: "Club handbook.pdf",
          page: 3,
          label: "page 3",
        },
      ],
      outcome: "answered",
      requestId: "req-stream-1",
      conversationId: CONVERSATION_ID,
    });
    expect(savedTurns).toHaveLength(1);
    expect(savedTurns[0]?.answer).toBe(done.answer.text);
    expect(savedTurns[0]?.citations).toEqual(done.answer.citations);
    expect(savedTurns[0]?.outcome).toBe(done.answer.outcome);
    expect(savedTurns[0]?.requestId).toBe(done.answer.requestId);
  });

  it("AC2: a removed citation number never appears in any delta, done, or saved message", async () => {
    const { handler, savedTurns } = makeStreamingStack(async function* () {
      yield "The fee is 50,000 VND [1]. ";
      yield "Extra rumor [";
      yield "7].";
    });

    const response = await handler(
      post({ question: "What is the fee?" }, { "x-request-id": "req-strip-7" }),
    );
    expect(response.headers.get("content-type")).toBe("application/x-ndjson");

    const events = await readNdjsonLines(response);
    const deltas = events
      .filter((e): e is { type: "delta"; text: string } => (e as { type: string }).type === "delta")
      .map((e) => e.text);
    for (const delta of deltas) {
      expect(delta).not.toContain("[7]");
      expect(delta).not.toContain("7");
    }
    const done = events.at(-1) as { type: "done"; answer: { text: string; citations: unknown[] } };
    expect(done.type).toBe("done");
    expect(done.answer.text).toBe("The fee is 50,000 VND [1]. Extra rumor.");
    expect(done.answer.citations).toHaveLength(1);
    expect(savedTurns[0]?.answer).toBe(done.answer.text);
  });

  it("TC2 (AC3): when the stream breaks mid-answer, ends without done and saves no half answer", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { handler, savedTurns } = makeStreamingStack(async function* () {
      yield "Half an answer ";
      throw new ProviderError("failure", "upstream dropped");
    });

    const response = await handler(
      post({ question: "What is the fee?" }, { "x-request-id": "req-broken" }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/x-ndjson");

    const events = await readNdjsonLines(response);
    expect(events.some((e) => (e as { type: string }).type === "delta")).toBe(true);
    expect(events.some((e) => (e as { type: string }).type === "done")).toBe(false);
    expect(savedTurns).toHaveLength(0);
    warnSpy.mockRestore();
  });

  it("ends without done when the finished answer breaks the contract, instead of hanging", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const broken = {
      ...answered,
      citations: [{ ...answered.citations[0], documentName: 42 as unknown as string }],
    };
    const response = await route({
      ...fakeService(),
      askStream: async (_input, { onDelta }) => {
        onDelta("Half an answer ");
        return broken;
      },
    }).handler(post({ question: "What is the fee?" }));

    // Read to the end: this never settled before the fix.
    await expect(readNdjsonLines(response)).resolves.toEqual([
      { type: "delta", text: "Half an answer " },
    ]);
    warnSpy.mockRestore();
  });

  it("Rules (#404): does not stream the fallback reply (both threshold miss and model refusal)", async () => {
    const thresholdCase = makeStreamingStack(
      async function* () {
        yield "should not run";
      },
      { visibleChunks: [] },
    );
    const thresholdRes = await thresholdCase.handler(
      post({ question: "Who won in 1998?" }, { "x-request-id": "req-fb-1" }),
    );
    expect(thresholdRes.headers.get("content-type")).toContain("application/json");
    expect(await thresholdRes.json()).toMatchObject({
      text: FALLBACK_REPLY,
      outcome: "not_available",
      citations: [],
    });
    expect(thresholdCase.savedTurns).toHaveLength(1);

    const modelRefusalCase = makeStreamingStack(async function* () {
      yield "I could not find ";
      yield "this in the club documents.";
    });
    const refusalRes = await modelRefusalCase.handler(
      post({ question: "Unrelated?" }, { "x-request-id": "req-fb-2" }),
    );
    expect(refusalRes.headers.get("content-type")).toContain("application/json");
    expect(await refusalRes.json()).toMatchObject({
      text: FALLBACK_REPLY,
      outcome: "not_available",
      citations: [],
    });
    expect(modelRefusalCase.savedTurns).toHaveLength(1);
  });

  it("returns 503 JSON and saves nothing when provider fails before streaming starts", async () => {
    const { handler, savedTurns } = makeStreamingStack(async function* () {
      throw new ProviderError("timeout", "provider timed out");
      yield "unreachable";
    });

    const response = await handler(
      post({ question: "What is the fee?" }, { "x-request-id": "req-503" }),
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "ai_unavailable", requestId: "req-503" });
    expect(savedTurns).toHaveLength(0);
  });

  it("Rules (#404, #424): never streams the Vietnamese fallback reply", async () => {
    const { handler, savedTurns } = makeStreamingStack(async function* () {
      yield "Mình không tìm thấy ";
      yield "thông tin này trong tài liệu của CLB.";
    });

    const response = await handler(
      post({ question: "Thủ đô của nước Úc là gì?" }, { "x-request-id": "req-fb-vi" }),
    );
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toMatchObject({
      text: FALLBACK_REPLY_VI,
      outcome: "not_available",
      citations: [],
    });
    expect(savedTurns).toHaveLength(1);
  });

  it("integrates #416 informal retry + #424 language + #405 streaming cleanly without double-streaming", async () => {
    let streamPass = 0;
    const { handler, savedTurns } = makeStreamingStack(
      async function* () {
        streamPass += 1;
        if (streamPass === 1) {
          yield FALLBACK_REPLY_VI;
          return;
        }
        yield "Phí hội viên là ";
        yield "50,000 VND mỗi học kỳ [1].";
      },
      {
        rewriteOnMiss: true,
        rewriteModel: {
          async generate() {
            return { text: "Phí hội viên mỗi học kỳ là bao nhiêu?", tokens: 12 };
          },
        },
      },
    );

    const original = "phi clb bn tien v ad";
    const response = await handler(post({ question: original }, { "x-request-id": "req-combo-1" }));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/x-ndjson");

    const events = await readNdjsonLines(response);
    const deltas = events
      .filter((e): e is { type: "delta"; text: string } => (e as { type: string }).type === "delta")
      .map((e) => e.text);
    expect(deltas.join("")).toBe("Phí hội viên là 50,000 VND mỗi học kỳ [1].");
    expect(deltas.join("")).not.toContain(FALLBACK_REPLY_VI);
    const done = events.at(-1) as { type: "done"; answer: { text: string; outcome: string } };
    expect(done.type).toBe("done");
    expect(done.answer.outcome).toBe("answered");
    expect(savedTurns).toHaveLength(1);
    expect(savedTurns[0]?.question).toBe(original);
    expect(savedTurns[0]?.answer).toBe(done.answer.text);
  });

  it("ends without done and saves nothing if an informal retry fails mid-stream after emitting deltas", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    let streamPass = 0;
    const { handler, savedTurns } = makeStreamingStack(
      async function* () {
        streamPass += 1;
        if (streamPass === 1) {
          yield FALLBACK_REPLY_VI;
          return;
        }
        yield "Phí hội viên là ";
        throw new ProviderError("failure", "upstream dropped mid-retry");
      },
      {
        rewriteOnMiss: true,
        rewriteModel: {
          async generate() {
            return { text: "Phí hội viên mỗi học kỳ là bao nhiêu?", tokens: 12 };
          },
        },
      },
    );

    const response = await handler(
      post({ question: "phi clb bn tien v ad" }, { "x-request-id": "req-combo-fail" }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/x-ndjson");

    const events = await readNdjsonLines(response);
    expect(events.some((e) => (e as { type: string }).type === "delta")).toBe(true);
    expect(events.some((e) => (e as { type: string }).type === "done")).toBe(false);
    expect(savedTurns).toHaveLength(0);
    warnSpy.mockRestore();
  });

  it.each([
    ["null", null],
    ["undefined", undefined],
  ])(
    "returns 403 consent_required JSON before any stream starts when consentAt is %s (#108)",
    async (_label, consentAt) => {
      let modelCalled = false;
      const savedTurns: Parameters<ConversationRepository["saveTurn"]>[0][] = [];
      const steps = createRagSteps({
        embedder: { embed: vi.fn().mockResolvedValue([[0.6, 0.8]]) },
        getSearchRepository: () => ({
          searchVector: async () => [HANDBOOK_CHUNK],
          searchKeyword: async () => [],
        }),
        languageModel: {
          generate: vi.fn().mockResolvedValue({ text: "unused", tokens: 1 }),
          async *stream() {
            modelCalled = true;
            yield "Should never stream [1].";
          },
        },
        rewriteOnMiss: false,
      });
      const service = new DefaultChatService((input) => runPipeline(input, steps), {
        assertOwn: async () => {},
        recentHistory: async () => [],
        saveTurn: async (turn) => {
          savedTurns.push(turn);
          return CONVERSATION_ID;
        },
      });
      const getSession = vi.fn().mockResolvedValue({ ...MEMBER_SESSION, consentAt });
      const withAuth = createWithAuth({ getSession });
      const handler = withErrorHandler(
        withChatEnabled(
          () => true,
          withAuth(withRole(CHAT_ALLOWED_ROLES, withConsent(createChatController(service)))),
        ),
      );

      const response = await handler(
        post({ question: "What is the fee?" }, { "x-request-id": "req-no-consent" }),
      );
      expect(response.status).toBe(403);
      expect(response.headers.get("content-type")).toContain("application/json");
      expect(await response.json()).toEqual({
        error: "consent_required",
        requestId: "req-no-consent",
      });
      expect(modelCalled).toBe(false);
      expect(savedTurns).toHaveLength(0);
    },
  );
});
