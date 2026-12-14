import { describe, expect, it, vi } from "vitest";
import { chatAnswerDtoSchema } from "@/contracts/chat.dto";
import { ProviderError } from "@/server/ai/errors";
import type { Embedder, LanguageModel } from "@/server/ai/ports";
import { createWithAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import type { Role, Session } from "@/server/modules/auth";
import type { AccessLevel, ChunkMatch, SearchRepository } from "@/server/modules/documents";
import { CHAT_ALLOWED_ROLES, FALLBACK_REPLY } from "../constants/chat.constants";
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
