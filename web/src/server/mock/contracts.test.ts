// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  accountDtoSchema,
  changePasswordResponseDtoSchema,
  consentResponseDtoSchema,
  invitationResponseDtoSchema,
  rosterPreviewDtoSchema,
  rosterResultDtoSchema,
  userDtoSchema,
  userListDtoSchema,
} from "@/contracts/accounts.dto";
import { auditListDtoSchema } from "@/contracts/audit.dto";
import { signInResponseDtoSchema, signOutResponseDtoSchema } from "@/contracts/auth.dto";
import { chatAnswerDtoSchema, chatStreamEventDtoSchema } from "@/contracts/chat.dto";
import { citationSourceDtoSchema } from "@/contracts/citations.dto";
import {
  conversationDtoSchema,
  conversationListDtoSchema,
  deleteConversationResponseDtoSchema,
  ratingResponseDtoSchema,
  renameConversationResponseDtoSchema,
} from "@/contracts/conversations.dto";
import {
  batchCreatedDtoSchema,
  batchStatusDtoSchema,
  documentDtoSchema,
  documentListDtoSchema,
  noContentDtoSchema,
} from "@/contracts/documents.dto";
import { withErrorHandler, type Handler } from "@/server/middlewares/withErrorHandler";
import * as account from "./accountHandlers";
import { resetMockAccounts } from "./accountStore";
import * as admin from "./adminHandlers";
import { adminState, mockIndexing, resetMockAdmin } from "./adminStore";
import * as chat from "./chatHandlers";
import { resetMockChat } from "./chatStore";
import * as auth from "./handlers";
import { CONSENT_COOKIE, SESSION_COOKIE, setCookie } from "./session";

// Issue #268: every response the local mock sends, success and error, is checked from the outside
// the way a screen reads it: the body goes through its schema in src/contracts/, like getJson does.
// A mock that drifts from its contract fails here before a screen is built on it.

const env = vi.hoisted(() => ({
  MOCK_AUTH_ENABLED: true,
  MOCK_CHAT_ENABLED: true,
  NODE_ENV: "development",
  SUPABASE_SECRET_KEY: "test-secret",
  MOCK_AUTH_ACCOUNTS: JSON.stringify([
    { email: "member@example.com", password: "member-test-pass", role: "member" },
    { email: "boss@example.com", password: "admin-test-pass", role: "admin" },
  ]),
}));
vi.mock("@/server/config/env", () => ({ getEnv: () => env }));

/** The error body of docs/ENDPOINTS.md ("Shared conventions"): a known code and the request id. */
const errorBodySchema = z.strictObject({
  error: z.enum([
    "invalid_request",
    "unauthenticated",
    "forbidden",
    "consent_required",
    "not_found",
    "conflict",
    "rate_limited",
    "internal_error",
    "not_implemented",
    "ai_unavailable",
  ]),
  requestId: z.string().min(1),
});

// Sessions -------------------------------------------------------------------

const pair = (value: string) => value.split(";")[0];
const MEMBER = "member@example.com";
const ADMIN = "boss@example.com";
type Who = "guest" | "member" | "admin" | "member, no consent";
const cookieOf = (who: Who) => {
  if (who === "guest") return "";
  const email = who === "admin" ? ADMIN : MEMBER;
  const session = pair(setCookie(SESSION_COOKIE, email));
  return who === "member, no consent"
    ? session
    : `${session}; ${pair(setCookie(CONSENT_COOKIE, [email]))}`;
};

function call(handler: Handler, method: string, path: string, who: Who, body?: unknown) {
  return withErrorHandler(handler)(
    new Request(`http://localhost${path}`, {
      method,
      headers: { cookie: cookieOf(who), "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

/** As `getJson` reads a reply: JSON, or null when there is no body (204). */
const read = (response: Response): Promise<unknown> => response.json().catch(() => null);

// Data the cases point at, made again for every test ---------------------------

interface Fixtures {
  readyDocumentId: string;
  failedDocumentId: string;
  batchId: string;
  ownUserId: string;
  signedInUserId: string;
  invitedUserId: string;
  conversationId: string;
  answerRequestId: string;
  chunkId: string;
  withdrawnChunkId: string;
}

async function makeFixtures(): Promise<Fixtures> {
  const state = adminState();
  const idOf = <T extends { id: string }>(items: T[], match: (item: T) => boolean) => {
    const found = items.find(match);
    if (!found) throw new Error("the mock data changed: a fixture is missing");
    return found.id;
  };
  const batch = await read(
    await call(admin.mockCreateBatch, "POST", "/api/documents/batches", "admin", {
      accessLevel: "member",
      academicYear: "2026",
      files: [{ name: "Contract Fixture.pdf", size: 1234 }],
    }),
  );
  const answer = chatAnswerDtoSchema.parse(
    await read(await call(chat.mockChat, "POST", "/api/chat", "member", { question: "Hi" })),
  );
  const refused = chatAnswerDtoSchema.parse(
    await read(
      await call(chat.mockChat, "POST", "/api/chat", "member", { question: "Fees #refused" }),
    ),
  );
  return {
    readyDocumentId: idOf(state.documents, (item) => item.status === "ready"),
    failedDocumentId: idOf(state.documents, (item) => item.status === "failed"),
    batchId: batchCreatedDtoSchema.parse(batch).batchId,
    ownUserId: idOf(state.users, (user) => user.email === ADMIN),
    signedInUserId: idOf(state.users, (user) => user.email === "thi.thu@example.com"),
    invitedUserId: idOf(state.users, (user) => user.lastSignInAt === null),
    conversationId: answer.conversationId ?? "",
    answerRequestId: answer.requestId,
    chunkId: answer.citations[0].chunkId,
    withdrawnChunkId: refused.citations.at(-1)?.chunkId ?? "",
  };
}

// One success and at least one error per mocked response ----------------------

const UNKNOWN = "00000000-0000-4000-8000-000000000000";
/** The 8 bytes every PNG starts with, which is all the mock checks. */
const PNG = `data:image/png;base64,${Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0]).toString("base64")}`;

interface Case {
  route: string;
  handler: Handler;
  who: Who;
  path: string | ((fx: Fixtures) => string);
  body?: unknown | ((fx: Fixtures) => unknown);
  status: number;
  /** The schema the screen parses a success with; errors use the error body. */
  schema?: z.ZodType;
  /** Runs with MOCK_AUTH_ENABLED=false, as everywhere outside a developer's machine. */
  switchedOff?: boolean;
}

const success: Case[] = [
  // Sign-in, sign-out, consent
  {
    route: "POST /api/auth/sign-in",
    handler: auth.mockSignIn,
    who: "guest",
    path: "/api/auth/sign-in",
    body: { email: MEMBER, password: "member-test-pass" },
    status: 200,
    schema: signInResponseDtoSchema,
  },
  {
    route: "POST /api/auth/sign-out",
    handler: auth.mockSignOut,
    who: "member",
    path: "/api/auth/sign-out",
    status: 204,
    schema: signOutResponseDtoSchema,
  },
  {
    route: "POST /api/consent",
    handler: auth.mockConsent,
    who: "member, no consent",
    path: "/api/consent",
    status: 200,
    schema: consentResponseDtoSchema,
  },
  // Chat, history, sources, ratings
  {
    route: "POST /api/chat",
    handler: chat.mockChat,
    who: "member",
    path: "/api/chat",
    body: { question: "What is the membership fee?" },
    status: 200,
    schema: chatAnswerDtoSchema,
  },
  {
    route: "POST /api/chat (not available)",
    handler: chat.mockChat,
    who: "member",
    path: "/api/chat",
    body: { question: "#weather today" },
    status: 200,
    schema: chatAnswerDtoSchema,
  },
  {
    route: "GET /api/conversations",
    handler: chat.mockListConversations,
    who: "member",
    path: "/api/conversations",
    status: 200,
    schema: conversationListDtoSchema,
  },
  {
    route: "GET /api/conversations/:id",
    handler: chat.mockGetConversation,
    who: "member",
    path: (fx) => `/api/conversations/${fx.conversationId}`,
    status: 200,
    schema: conversationDtoSchema,
  },
  {
    route: "PATCH /api/conversations/:id",
    handler: chat.mockRenameConversation,
    who: "member",
    path: (fx) => `/api/conversations/${fx.conversationId}`,
    body: { title: "Renamed conversation" },
    status: 200,
    schema: renameConversationResponseDtoSchema,
  },
  {
    route: "DELETE /api/conversations/:id",
    handler: chat.mockDeleteConversation,
    who: "member",
    path: (fx) => `/api/conversations/${fx.conversationId}`,
    status: 204,
    schema: deleteConversationResponseDtoSchema,
  },
  {
    route: "GET /api/citations/:id",
    handler: chat.mockCitation,
    who: "member",
    path: (fx) => `/api/citations/${fx.chunkId}`,
    status: 200,
    schema: citationSourceDtoSchema,
  },
  {
    route: "GET /api/citations/:id (refused)",
    handler: chat.mockCitation,
    who: "member",
    path: (fx) => `/api/citations/${fx.withdrawnChunkId}`,
    status: 200,
    schema: citationSourceDtoSchema,
  },
  {
    route: "POST /api/ratings",
    handler: chat.mockRating,
    who: "member",
    path: "/api/ratings",
    body: (fx: Fixtures) => ({ requestId: fx.answerRequestId, rating: "up" }),
    status: 204,
    schema: ratingResponseDtoSchema,
  },
  // The signed-in person's account
  {
    route: "GET /api/account",
    handler: account.mockGetAccount,
    who: "member",
    path: "/api/account",
    status: 200,
    schema: accountDtoSchema,
  },
  {
    route: "PATCH /api/account",
    handler: account.mockUpdateAccount,
    who: "member",
    path: "/api/account",
    body: { name: "Renamed Member" },
    status: 200,
    schema: accountDtoSchema,
  },
  {
    route: "POST /api/account/avatar",
    handler: account.mockSaveAvatar,
    who: "member",
    path: "/api/account/avatar",
    body: { image: PNG },
    status: 200,
    schema: accountDtoSchema,
  },
  {
    route: "DELETE /api/account/avatar",
    handler: account.mockRemoveAvatar,
    who: "member",
    path: "/api/account/avatar",
    status: 200,
    schema: accountDtoSchema,
  },
  {
    route: "POST /api/account/password",
    handler: account.mockChangePassword,
    who: "member",
    path: "/api/account/password",
    body: { currentPassword: "member-test-pass", newPassword: "a-new-test-pass" },
    status: 204,
    schema: changePasswordResponseDtoSchema,
  },
  // Documents and batches
  {
    route: "GET /api/documents",
    handler: admin.mockListDocuments,
    who: "admin",
    path: "/api/documents?versions=all",
    status: 200,
    schema: documentListDtoSchema,
  },
  {
    route: "PATCH /api/documents/:id",
    handler: admin.mockUpdateDocument,
    who: "admin",
    path: (fx) => `/api/documents/${fx.readyDocumentId}`,
    body: { accessLevel: "ebmb" },
    status: 200,
    schema: documentDtoSchema,
  },
  {
    route: "DELETE /api/documents/:id",
    handler: admin.mockDeleteDocument,
    who: "admin",
    path: (fx) => `/api/documents/${fx.readyDocumentId}`,
    status: 204,
    schema: noContentDtoSchema,
  },
  {
    route: "POST /api/documents/:id/retry",
    handler: admin.mockRetryDocument,
    who: "admin",
    path: (fx) => `/api/documents/${fx.failedDocumentId}/retry`,
    status: 202,
    schema: noContentDtoSchema,
  },
  {
    route: "POST /api/documents/batches",
    handler: admin.mockCreateBatch,
    who: "admin",
    path: "/api/documents/batches",
    body: { accessLevel: "ebmb", academicYear: "2026", files: [{ name: "New.pdf", size: 10 }] },
    status: 201,
    schema: batchCreatedDtoSchema,
  },
  {
    route: "POST /api/documents/batches/:id/uploaded",
    handler: admin.mockBatchUploaded,
    who: "admin",
    path: (fx) => `/api/documents/batches/${fx.batchId}/uploaded`,
    status: 204,
    schema: noContentDtoSchema,
  },
  {
    route: "GET /api/documents/batches/:id",
    handler: admin.mockBatchStatus,
    who: "admin",
    path: (fx) => `/api/documents/batches/${fx.batchId}`,
    status: 200,
    schema: batchStatusDtoSchema,
  },
  // Accounts and roster
  {
    route: "GET /api/users",
    handler: admin.mockListUsers,
    who: "admin",
    path: "/api/users?role=member&page=1&pageSize=5",
    status: 200,
    schema: userListDtoSchema,
  },
  {
    route: "POST /api/users",
    handler: admin.mockCreateUser,
    who: "admin",
    path: "/api/users",
    body: { name: "New Person", email: "new.person@example.com", role: "member" },
    status: 201,
    schema: userDtoSchema,
  },
  {
    route: "PATCH /api/users/:id",
    handler: admin.mockUpdateUser,
    who: "admin",
    path: (fx) => `/api/users/${fx.signedInUserId}`,
    body: { role: "ebmb" },
    status: 200,
    schema: userDtoSchema,
  },
  {
    route: "POST /api/users/:id/invitation",
    handler: admin.mockResendInvitation,
    who: "admin",
    path: (fx) => `/api/users/${fx.invitedUserId}/invitation`,
    status: 204,
    schema: invitationResponseDtoSchema,
  },
  {
    route: "POST /api/users/import/preview",
    handler: admin.mockRosterPreview,
    who: "admin",
    path: "/api/users/import/preview",
    body: { csv: "name,email,role\nA Person,a@example.com,member\nB,nope,member\n" },
    status: 200,
    schema: rosterPreviewDtoSchema,
  },
  {
    route: "POST /api/users/import",
    handler: admin.mockRosterSave,
    who: "admin",
    path: "/api/users/import",
    body: { csv: "name,email,role\nA Person,a@example.com,member\n" },
    status: 200,
    schema: rosterResultDtoSchema,
  },
  // Audit log
  {
    route: "GET /api/audit",
    handler: admin.mockListAudit,
    who: "admin",
    path: "/api/audit?from=2020-01-01",
    status: 200,
    schema: auditListDtoSchema,
  },
];

const errors: Case[] = [
  {
    route: "POST /api/auth/sign-in, wrong password",
    handler: auth.mockSignIn,
    who: "guest",
    path: "/api/auth/sign-in",
    body: { email: MEMBER, password: "wrong" },
    status: 401,
  },
  {
    route: "POST /api/auth/sign-in, malformed email",
    handler: auth.mockSignIn,
    who: "guest",
    path: "/api/auth/sign-in",
    body: { email: "not-an-email", password: "x" },
    status: 400,
  },
  {
    // Sign-out cannot fail while the mock is on; switched off, it does not exist.
    route: "POST /api/auth/sign-out, mock switched off",
    handler: auth.mockSignOut,
    who: "member",
    path: "/api/auth/sign-out",
    status: 404,
    switchedOff: true,
  },
  {
    route: "POST /api/consent, no session",
    handler: auth.mockConsent,
    who: "guest",
    path: "/api/consent",
    status: 401,
  },
  {
    route: "POST /api/chat, empty question",
    handler: chat.mockChat,
    who: "member",
    path: "/api/chat",
    body: { question: "   " },
    status: 400,
  },
  {
    route: "POST /api/chat, AI provider down",
    handler: chat.mockChat,
    who: "member",
    path: "/api/chat",
    body: { question: "#error" },
    status: 503,
  },
  {
    route: "GET /api/conversations, notice not accepted",
    handler: chat.mockListConversations,
    who: "member, no consent",
    path: "/api/conversations",
    status: 403,
  },
  {
    route: "GET /api/conversations/:id, not the caller's",
    handler: chat.mockGetConversation,
    who: "member",
    path: `/api/conversations/${UNKNOWN}`,
    status: 404,
  },
  {
    route: "PATCH /api/conversations/:id, not the caller's",
    handler: chat.mockRenameConversation,
    who: "member",
    path: `/api/conversations/${UNKNOWN}`,
    body: { title: "Renamed conversation" },
    status: 404,
  },
  {
    route: "PATCH /api/conversations/:id, empty title",
    handler: chat.mockRenameConversation,
    who: "member",
    path: (fx) => `/api/conversations/${fx.conversationId}`,
    body: { title: "   " },
    status: 400,
  },
  {
    route: "DELETE /api/conversations/:id, not the caller's",
    handler: chat.mockDeleteConversation,
    who: "member",
    path: `/api/conversations/${UNKNOWN}`,
    status: 404,
  },
  {
    route: "GET /api/citations/:id, guest",
    handler: chat.mockCitation,
    who: "guest",
    path: (fx) => `/api/citations/${fx.chunkId}`,
    status: 401,
  },
  {
    route: "POST /api/ratings, unknown rating",
    handler: chat.mockRating,
    who: "member",
    path: "/api/ratings",
    body: { requestId: "x", rating: "meh" },
    status: 400,
  },
  {
    route: "GET /api/account, guest",
    handler: account.mockGetAccount,
    who: "guest",
    path: "/api/account",
    status: 401,
  },
  {
    route: "PATCH /api/account, empty name",
    handler: account.mockUpdateAccount,
    who: "member",
    path: "/api/account",
    body: { name: " " },
    status: 400,
  },
  {
    route: "POST /api/account/avatar, bytes are not a picture",
    handler: account.mockSaveAvatar,
    who: "member",
    path: "/api/account/avatar",
    body: { image: "data:image/png;base64,aGVsbG8=" },
    status: 400,
  },
  {
    route: "DELETE /api/account/avatar, guest",
    handler: account.mockRemoveAvatar,
    who: "guest",
    path: "/api/account/avatar",
    status: 401,
  },
  {
    route: "POST /api/account/password, wrong current password",
    handler: account.mockChangePassword,
    who: "member",
    path: "/api/account/password",
    body: { currentPassword: "wrong-pass", newPassword: "a-new-test-pass" },
    status: 400,
  },
  {
    route: "GET /api/documents, member",
    handler: admin.mockListDocuments,
    who: "member",
    path: "/api/documents",
    status: 403,
  },
  {
    route: "PATCH /api/documents/:id, unknown id",
    handler: admin.mockUpdateDocument,
    who: "admin",
    path: `/api/documents/${UNKNOWN}`,
    body: { accessLevel: "ebmb" },
    status: 404,
  },
  {
    route: "DELETE /api/documents/:id, unknown id",
    handler: admin.mockDeleteDocument,
    who: "admin",
    path: `/api/documents/${UNKNOWN}`,
    status: 404,
  },
  {
    route: "POST /api/documents/:id/retry, not failed",
    handler: admin.mockRetryDocument,
    who: "admin",
    path: (fx) => `/api/documents/${fx.readyDocumentId}/retry`,
    status: 409,
  },
  {
    route: "POST /api/documents/batches, file over 20 MB",
    handler: admin.mockCreateBatch,
    who: "admin",
    path: "/api/documents/batches",
    body: { accessLevel: "ebmb", academicYear: "2026", files: [{ name: "Big.pdf", size: 21e6 }] },
    status: 400,
  },
  {
    route: "POST /api/documents/batches/:id/uploaded, unknown batch",
    handler: admin.mockBatchUploaded,
    who: "admin",
    path: `/api/documents/batches/${UNKNOWN}/uploaded`,
    status: 404,
  },
  {
    route: "GET /api/documents/batches/:id, unknown batch",
    handler: admin.mockBatchStatus,
    who: "admin",
    path: `/api/documents/batches/${UNKNOWN}`,
    status: 404,
  },
  {
    route: "GET /api/users, page size over 100",
    handler: admin.mockListUsers,
    who: "admin",
    path: "/api/users?pageSize=500",
    status: 400,
  },
  {
    route: "POST /api/users, email already used",
    handler: admin.mockCreateUser,
    who: "admin",
    path: "/api/users",
    body: { name: "Again", email: MEMBER, role: "member" },
    status: 409,
  },
  {
    route: "PATCH /api/users/:id, own account",
    handler: admin.mockUpdateUser,
    who: "admin",
    path: (fx) => `/api/users/${fx.ownUserId}`,
    body: { status: "deactivated" },
    status: 409,
  },
  {
    route: "POST /api/users/:id/invitation, already signed in",
    handler: admin.mockResendInvitation,
    who: "admin",
    path: (fx) => `/api/users/${fx.signedInUserId}/invitation`,
    status: 409,
  },
  {
    route: "POST /api/users/import/preview, no email column",
    handler: admin.mockRosterPreview,
    who: "admin",
    path: "/api/users/import/preview",
    body: { csv: "name,role\nA Person,member\n" },
    status: 400,
  },
  {
    route: "POST /api/users/import, no email column",
    handler: admin.mockRosterSave,
    who: "admin",
    path: "/api/users/import",
    body: { csv: "name,role\nA Person,member\n" },
    status: 400,
  },
  {
    route: "GET /api/audit, member",
    handler: admin.mockListAudit,
    who: "member",
    path: "/api/audit",
    status: 403,
  },
];

const methodOf = (route: string) => route.split(" ")[0];

let fx: Fixtures;

beforeEach(async () => {
  env.MOCK_AUTH_ENABLED = true;
  env.MOCK_CHAT_ENABLED = true;
  env.NODE_ENV = "development";
  chat.mockDelays.answer = 0;
  chat.mockDelays.word = 0;
  mockIndexing.perFileMs = 0;
  resetMockAccounts();
  resetMockAdmin();
  resetMockChat();
  fx = await makeFixtures();
});

async function run(test: Case): Promise<Response> {
  const path = typeof test.path === "function" ? test.path(fx) : test.path;
  const body = typeof test.body === "function" ? test.body(fx) : test.body;
  if (test.switchedOff) env.MOCK_AUTH_ENABLED = false;
  return call(test.handler, methodOf(test.route), path, test.who, body);
}

describe("every mocked response parses with its contract (#268)", () => {
  it.each(success.map((test) => [test.route, test] as const))("%s", async (_route, test) => {
    const response = await run(test);
    expect(response.status).toBe(test.status);
    const parsed = test.schema?.safeParse(await read(response));
    expect(parsed?.error).toBeUndefined();
  });

  it("streams events that each parse, and ends with the checked answer", async () => {
    const response = await call(chat.mockChat, "POST", "/api/chat", "member", {
      question: "#stream fees",
    });
    expect(response.headers.get("content-type")).toBe("application/x-ndjson");
    const lines = (await response.text()).split("\n").filter((line) => line.trim());
    const events = lines.map((line) => chatStreamEventDtoSchema.parse(JSON.parse(line)));
    expect(events.at(-1)?.type).toBe("done");
    expect(events.slice(0, -1).every((event) => event.type === "delta")).toBe(true);
  });
});

describe("every mocked error is the shared error body (#268)", () => {
  it.each(errors.map((test) => [test.route, test] as const))("%s", async (_route, test) => {
    const response = await run(test);
    expect(response.status).toBe(test.status);
    const body = errorBodySchema.parse(await read(response));
    // The body names the same request as the header, so a member can quote either.
    expect(body.requestId).toBe(response.headers.get("x-request-id"));
  });
});

// Every handler a route file can call. mockReset is a developer helper that redirects to
// /sign-in; mockOr only chooses between the mock and the real chat.
const handlers = Object.entries({ ...auth, ...chat, ...account, ...admin }).filter(
  (entry): entry is [string, Handler] =>
    entry[0].startsWith("mock") && typeof entry[1] === "function" && entry[0] !== "mockOr",
);

describe("coverage of the mock (#268)", () => {
  it.each(handlers.filter(([name]) => name !== "mockReset"))(
    "%s has a success case and an error case",
    (_name, handler) => {
      expect(success.some((test) => test.handler === handler)).toBe(true);
      expect(errors.some((test) => test.handler === handler)).toBe(true);
    },
  );
});

describe("a production build never serves the mock (#268)", () => {
  it.each(handlers)("%s answers 404, even with the flag on", async (_name, handler) => {
    env.NODE_ENV = "production";
    const response = await call(handler, "POST", "/api/x", "admin", {});
    expect(response.status).toBe(404);
    expect(errorBodySchema.parse(await read(response)).error).toBe("not_found");
  });

  it("the chat route falls through to the real controller", () => {
    env.NODE_ENV = "production";
    const real = vi.fn<Handler>();
    chat.mockOr(chat.mockChat, real)(new Request("http://localhost/api/chat"), { requestId: "r" });
    expect(real).toHaveBeenCalledOnce();
  });
});
