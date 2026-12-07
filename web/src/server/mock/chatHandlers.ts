import "server-only";
import {
  chatAnswerDtoSchema,
  chatRequestDtoSchema,
  chatStreamEventDtoSchema,
  type ChatAnswerDto,
  type ChatStreamEventDto,
} from "@/contracts/chat.dto";
import { citationSourceDtoSchema } from "@/contracts/citations.dto";
import {
  conversationDtoSchema,
  conversationListDtoSchema,
  ratingRequestDtoSchema,
  renameConversationRequestDtoSchema,
  renameConversationResponseDtoSchema,
} from "@/contracts/conversations.dto";
import type { Handler } from "@/server/middlewares/withErrorHandler";
import { isDeactivated } from "./adminStore";
import {
  citedAnswer,
  findSource,
  notAvailableAnswer,
  refusedAnswer,
  streamedAnswer,
  tableAnswer,
} from "./chatData";
import { breaksNow, conversationsOf, removeConversation, renameConversation } from "./chatStore";
import { mockChatEnabled, mockEnabled, type MockAccount } from "./config";
import { SESSION_COOKIE, clearCookie, consentedEmails, sessionAccount } from "./session";

// TEMPORARY MOCK of the chat routes. A #word in the question picks the screen state; see
// docs/ENDPOINTS.md. Nothing here reads a document or calls an AI provider.

/** Pauses that let the waiting and streaming screens be seen. Tests set them to 0. */
export const mockDelays = { answer: 2200, word: 70 };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const fail = (status: number, error: string, requestId: string, headers?: HeadersInit) =>
  Response.json({ error, requestId }, { status, headers });

type MemberHandler = (
  request: Request,
  context: { requestId: string; account: MockAccount },
) => Promise<Response>;

/** Only a signed-in account that has accepted the notice may use the chat. */
export const memberOnly =
  (handler: MemberHandler): Handler =>
  async (request, { requestId }) => {
    if (!mockEnabled()) return fail(404, "not_found", requestId);
    const cookies = request.headers.get("cookie");
    const account = sessionAccount(cookies);
    // 401 for a deactivated account too (docs/ENDPOINTS.md).
    if (!account || isDeactivated(account.email)) return fail(401, "unauthenticated", requestId);
    if (!consentedEmails(cookies).includes(account.email)) {
      return fail(403, "consent_required", requestId);
    }
    return handler(request, { requestId, account });
  };

/**
 * With the real chat on, nothing real keeps history, opens sources or saves ratings yet. They say
 * so, instead of showing made-up data beside real answers or claiming to have saved something.
 */
const mockChatOnly =
  (handler: MemberHandler): MemberHandler =>
  async (request, context) =>
    mockChatEnabled() ? handler(request, context) : fail(501, "not_implemented", context.requestId);

const lastSegment = (request: Request) =>
  decodeURIComponent(new URL(request.url).pathname.split("/").pop() ?? "");

/** Lower case without Vietnamese marks, so typing with or without accents works the same. */
const plain = (text: string) =>
  text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");

const looksVietnamese = (question: string) =>
  /[ăâđêôơư]|\p{M}/u.test(question.toLowerCase().normalize("NFD")) ||
  /\b(la gi|lam gi|bao nhieu|cau lac bo|cong nghe|thoi tiet)\b/.test(plain(question));

function save(
  email: string,
  conversationId: string,
  question: string,
  answer: ChatAnswerDto,
): void {
  const own = conversationsOf(email);
  const index = own.findIndex((conversation) => conversation.id === conversationId);
  const conversation =
    index < 0
      ? { id: conversationId, title: question.slice(0, 80), updatedAt: "", turns: [] }
      : own.splice(index, 1)[0];
  const turn = { question, answer, rating: null };
  // Only a finished answer is ever saved, so a broken stream leaves nothing behind.
  conversation.turns.push(turn);
  conversation.updatedAt = new Date().toISOString();
  own.unshift(conversation);
}

/** Sends the text word by word. With `breakHalfway`, it ends before the final answer. */
function stream(answer: ChatAnswerDto, breakHalfway: boolean, onDone: () => void): Response {
  const words = answer.text.match(/\S+\s*|\s+/g) ?? [];
  const encoder = new TextEncoder();
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: ChatStreamEventDto) =>
        controller.enqueue(
          encoder.encode(`${JSON.stringify(chatStreamEventDtoSchema.parse(event))}\n`),
        );
      const count = breakHalfway ? Math.ceil(words.length / 2) : words.length;
      for (const word of words.slice(0, count)) {
        await sleep(mockDelays.word);
        if (cancelled) return;
        send({ type: "delta", text: word });
      }
      if (!breakHalfway) {
        onDone();
        send({ type: "done", answer });
      }
      controller.close();
    },
    cancel() {
      cancelled = true;
    },
  });
  return new Response(body, {
    headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" },
  });
}

export const mockChat: Handler = memberOnly(async (request, { requestId, account }) => {
  const input = chatRequestDtoSchema.parse(await request.json().catch(() => undefined));
  const words = plain(input.question);
  const has = (pattern: RegExp) => pattern.test(words);
  const vietnamese = looksVietnamese(input.question);
  await sleep(mockDelays.answer);

  if (has(/#maintenance\b/)) return fail(404, "not_found", requestId);
  if (has(/#expired\b/)) {
    return fail(401, "unauthenticated", requestId, { "Set-Cookie": clearCookie(SESSION_COOKIE) });
  }
  if (has(/#error\b/)) return fail(503, "ai_unavailable", requestId);

  const broken = has(/#broken\b/);
  const streaming = broken || has(/#stream\b/);
  const content = has(/#(weather|thoi tiet)\b/)
    ? notAvailableAnswer(vietnamese)
    : has(/#refused\b/)
      ? refusedAnswer()
      : has(/#(table|bang)\b/)
        ? tableAnswer(vietnamese)
        : streaming
          ? streamedAnswer(vietnamese)
          : citedAnswer(vietnamese);

  const conversationId = input.conversationId ?? crypto.randomUUID();
  const answer = chatAnswerDtoSchema.parse({ ...content, requestId, conversationId });
  const keep = () => save(account.email, conversationId, input.question, answer);

  if (streaming) return stream(answer, broken && breaksNow(`${account.email}:${words}`), keep);
  keep();
  return Response.json(answer);
});

export const mockListConversations: Handler = memberOnly(async (request, { account }) => {
  if (!mockChatEnabled()) {
    return Response.json({ items: [], page: 1, pageSize: 20, total: 0 });
  }
  const query = new URL(request.url).searchParams;
  const page = Math.max(1, Number(query.get("page")) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(query.get("pageSize")) || 20));
  const own = conversationsOf(account.email);
  return Response.json(
    // Parsing with the contract drops the messages from each row.
    conversationListDtoSchema.parse({
      items: own.slice((page - 1) * pageSize, page * pageSize),
      page,
      pageSize,
      total: own.length,
    }),
  );
});

export const mockGetConversation: Handler = memberOnly(
  mockChatOnly(async (request, { requestId, account }) => {
    const found = conversationsOf(account.email).find((item) => item.id === lastSegment(request));
    // Someone else's conversation looks exactly like one that does not exist.
    return found
      ? Response.json(conversationDtoSchema.parse(found))
      : fail(404, "not_found", requestId);
  }),
);

export const mockDeleteConversation: Handler = memberOnly(
  mockChatOnly(async (request, { requestId, account }) =>
    removeConversation(account.email, lastSegment(request))
      ? new Response(null, { status: 204 })
      : fail(404, "not_found", requestId),
  ),
);

export const mockRenameConversation: Handler = memberOnly(
  mockChatOnly(async (request, { requestId, account }) => {
    // A bad body throws a ZodError, which withErrorHandler turns into 400 invalid_request.
    const { title } = renameConversationRequestDtoSchema.parse(
      await request.json().catch(() => undefined),
    );
    const renamed = renameConversation(account.email, lastSegment(request), title);
    // Someone else's conversation looks exactly like one that does not exist.
    return renamed
      ? Response.json(renameConversationResponseDtoSchema.parse(renamed))
      : fail(404, "not_found", requestId);
  }),
);

export const mockCitation: Handler = memberOnly(
  mockChatOnly(async (request) =>
    Response.json(citationSourceDtoSchema.parse(findSource(lastSegment(request))), {
      headers: { "Cache-Control": "no-store" },
    }),
  ),
);

export const mockRating: Handler = memberOnly(
  mockChatOnly(async (request, { account }) => {
    const input = ratingRequestDtoSchema.parse(await request.json().catch(() => undefined));
    for (const conversation of conversationsOf(account.email)) {
      for (const turn of conversation.turns) {
        if (turn.answer.requestId === input.requestId) turn.rating = input.rating;
      }
    }
    return new Response(null, { status: 204 });
  }),
);

/** While the mock chat is on, it answers in place of the real route; otherwise the real one. */
export const mockOr =
  (mock: Handler, real: Handler): Handler =>
  (request, context) =>
    mockChatEnabled() ? mock(request, context) : real(request, context);
