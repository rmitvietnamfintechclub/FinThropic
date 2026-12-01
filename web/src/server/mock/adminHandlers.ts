import "server-only";
import {
  createUserRequestDtoSchema,
  rosterPreviewDtoSchema,
  rosterRequestDtoSchema,
  rosterResultDtoSchema,
  updateUserRequestDtoSchema,
  userDtoSchema,
  userListDtoSchema,
  userQueryDtoSchema,
  type RosterRowDto,
  type UserDto,
} from "@/contracts/accounts.dto";
import { auditListDtoSchema, auditQueryDtoSchema } from "@/contracts/audit.dto";
import {
  batchCreatedDtoSchema,
  batchRequestDtoSchema,
  batchStatusDtoSchema,
  documentDtoSchema,
  documentListDtoSchema,
  documentQueryDtoSchema,
  fileTypeOf,
  updateDocumentRequestDtoSchema,
} from "@/contracts/documents.dto";
import { unansweredListDtoSchema } from "@/contracts/unanswered.dto";
import type { Handler } from "@/server/middlewares/withErrorHandler";
import { nameOf } from "./accountStore";
import { adminState, record, startIndexing, type MockDocument } from "./adminStore";
import { memberOnly } from "./chatHandlers";
import type { MockAccount } from "./config";

// TEMPORARY MOCK of the admin routes. Every one needs a signed-in Admin (401, then 403). No file
// content ever arrives here: a batch sends names and sizes only.

const fail = (status: number, error: string, requestId: string) =>
  Response.json({ error, requestId }, { status });
const noContent = (status = 204) => new Response(null, { status });
const notFound = (requestId: string) => fail(404, "not_found", requestId);

type AdminHandler = (
  request: Request,
  context: { requestId: string; account: MockAccount },
) => Promise<Response>;

const adminOnly = (handler: AdminHandler): Handler =>
  memberOnly(async (request, context) =>
    context.account.role === "admin"
      ? handler(request, context)
      : fail(403, "forbidden", context.requestId),
  );

const url = (request: Request) => new URL(request.url);
/** The id in /api/x/:id or /api/x/:id/action. */
const idAt = (request: Request, fromEnd = 0) =>
  decodeURIComponent(
    url(request)
      .pathname.split("/")
      .at(-1 - fromEnd) ?? "",
  );
const body = (request: Request) => request.json().catch(() => undefined);
const query = (request: Request) => Object.fromEntries(url(request).searchParams);

const paged = <T>(all: T[], { page, pageSize }: { page: number; pageSize: number }) => ({
  items: all.slice((page - 1) * pageSize, page * pageSize),
  page,
  pageSize,
  total: all.length,
});

const has = (text: string, part: string) => text.toLowerCase().includes(part.trim().toLowerCase());

// Documents ------------------------------------------------------------------

export const mockListDocuments = adminOnly(async (request) => {
  const filter = documentQueryDtoSchema.parse(query(request));
  const found = adminState()
    .documents.filter(
      (item) =>
        has(item.name, filter.search) &&
        (!filter.status || item.status === filter.status) &&
        (!filter.accessLevel || item.accessLevel === filter.accessLevel) &&
        (filter.versions === "all" || item.isCurrent),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  // Parsing drops the fields only the mock needs.
  return Response.json(documentListDtoSchema.parse(paged(found, filter)));
});

export const mockUpdateDocument = adminOnly(async (request, { requestId, account }) => {
  const input = updateDocumentRequestDtoSchema.parse(await body(request));
  const document = adminState().documents.find((item) => item.id === idAt(request));
  if (!document) return notFound(requestId);
  document.accessLevel = input.accessLevel;
  record(nameOf(account), "level change", document.name);
  return Response.json(documentDtoSchema.parse(document));
});

export const mockDeleteDocument = adminOnly(async (request, { requestId, account }) => {
  const state = adminState();
  const document = state.documents.find((item) => item.id === idAt(request));
  if (!document) return notFound(requestId);
  state.documents.splice(state.documents.indexOf(document), 1);
  for (const other of state.documents) {
    if (other.supersedes?.id === document.id) other.supersedes = null;
  }
  record(nameOf(account), "delete document", document.name);
  return noContent();
});

export const mockRetryDocument = adminOnly(async (request, { requestId }) => {
  const document = adminState().documents.find((item) => item.id === idAt(request, 1));
  if (!document) return notFound(requestId);
  if (document.status !== "failed") return fail(409, "conflict", requestId);
  startIndexing(document);
  return noContent(202);
});

export const mockCreateBatch = adminOnly(async (request, { account }) => {
  // The contract refuses a wrong type, a file over 20 MB and more than 20 files.
  const input = batchRequestDtoSchema.parse(await body(request));
  const state = adminState();
  const batchId = crypto.randomUUID();
  const ids: string[] = [];
  const files = input.files.map((file) => {
    // By name and size before uploading; the first copy is kept (#130).
    const first = state.documents.find(
      (item) => item.name === file.name && (item.size === file.size || item.status !== "failed"),
    );
    if (first) {
      return { name: file.name, documentId: null, uploadUrl: null, duplicateOf: first.name };
    }
    const older = state.documents.find((item) => item.id === file.supersedesId);
    const document: MockDocument = {
      id: crypto.randomUUID(),
      name: file.name,
      size: file.size,
      fileType: fileTypeOf(file.name) ?? "pdf",
      accessLevel: input.accessLevel,
      status: "uploading",
      owner: nameOf(account),
      error: null,
      createdAt: new Date().toISOString(),
      academicYear: input.academicYear ?? null,
      effectiveDate: input.effectiveDate ?? null,
      isCurrent: true,
      supersedes: older ? { id: older.id, name: older.name } : null,
      willFail: file.name.toLowerCase().includes("broken"),
    };
    state.documents.push(document);
    ids.push(document.id);
    record(nameOf(account), "upload", file.name);
    return { name: file.name, documentId: document.id, uploadUrl: null, duplicateOf: null };
  });
  state.batches.set(batchId, ids);
  return Response.json(batchCreatedDtoSchema.parse({ batchId, files }), { status: 201 });
});

export const mockBatchUploaded = adminOnly(async (request, { requestId }) => {
  const state = adminState();
  const ids = state.batches.get(idAt(request, 1));
  if (!ids) return notFound(requestId);
  ids.forEach((id, position) => {
    const document = state.documents.find((item) => item.id === id);
    if (document?.status === "uploading") startIndexing(document, position);
  });
  return noContent();
});

export const mockBatchStatus = adminOnly(async (request, { requestId }) => {
  const state = adminState();
  const batchId = idAt(request);
  const ids = state.batches.get(batchId);
  if (!ids) return notFound(requestId);
  const files = state.documents
    .filter((item) => ids.includes(item.id))
    .map(({ id, status, error }) => ({ documentId: id, status, error }));
  return Response.json(batchStatusDtoSchema.parse({ batchId, files }));
});

// Accounts -------------------------------------------------------------------

export const mockListUsers = adminOnly(async (request) => {
  const filter = userQueryDtoSchema.parse(query(request));
  const found = adminState().users.filter(
    (user) =>
      (has(user.name, filter.search) || has(user.email, filter.search)) &&
      (!filter.role || user.role === filter.role) &&
      (!filter.status || user.status === filter.status),
  );
  return Response.json(userListDtoSchema.parse(paged(found, filter)));
});

const newUser = (name: string, email: string, role: UserDto["role"]): UserDto => ({
  id: crypto.randomUUID(),
  name,
  email,
  role,
  status: "active",
  lastSignInAt: null,
});

const emailTaken = (email: string) =>
  adminState().users.some((user) => user.email.toLowerCase() === email.toLowerCase());

export const mockCreateUser = adminOnly(async (request, { requestId, account }) => {
  const input = createUserRequestDtoSchema.parse(await body(request));
  if (emailTaken(input.email)) return fail(409, "conflict", requestId);
  const user = newUser(input.name, input.email, input.role);
  adminState().users.unshift(user);
  record(nameOf(account), "create account", user.email);
  return Response.json(userDtoSchema.parse(user), {
    status: 201,
    headers: { Location: `/api/users/${user.id}` },
  });
});

export const mockUpdateUser = adminOnly(async (request, { requestId, account }) => {
  const change = updateUserRequestDtoSchema.parse(await body(request));
  const { users } = adminState();
  const user = users.find((item) => item.id === idAt(request));
  if (!user) return notFound(requestId);
  // #237: not one's own role or status, and never leave no active Admin.
  const losesAdmin =
    user.role === "admin" &&
    user.status === "active" &&
    ((change.role && change.role !== "admin") || change.status === "deactivated");
  const lastAdmin =
    users.filter((item) => item.role === "admin" && item.status === "active").length <= 1;
  if (user.email === account.email || (losesAdmin && lastAdmin)) {
    return fail(409, "conflict", requestId);
  }
  if (change.role) {
    user.role = change.role;
    record(nameOf(account), "role change", user.email);
  }
  if (change.status) {
    user.status = change.status;
    const action = change.status === "active" ? "reactivated" : "deactivate";
    record(nameOf(account), action, user.email);
  }
  return Response.json(userDtoSchema.parse(user));
});

export const mockResendInvitation = adminOnly(async (request, { requestId }) => {
  const user = adminState().users.find((item) => item.id === idAt(request, 1));
  if (!user) return notFound(requestId);
  if (user.lastSignInAt || user.status !== "active") return fail(409, "conflict", requestId);
  return noContent();
});

// Roster import --------------------------------------------------------------

/** Splits one CSV line; quotes may hold commas. Enough for the mock's three columns. */
function cells(line: string): string[] {
  return [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(,|$)/g)]
    .slice(0, line.endsWith(",") ? undefined : -1)
    .map(([, cell]) => cell.trim().replace(/^"|"$/g, "").replace(/""/g, '"').trim());
}

/** The rows with what would happen to each, or null when the header lacks a column. */
function readRoster(csv: string): RosterRowDto[] | null {
  const lines = csv.replace(/^﻿/, "").split(/\r?\n/);
  const header = cells(lines[0] ?? "").map((name) => name.toLowerCase());
  const at = ["name", "email", "role"].map((name) => header.indexOf(name));
  if (at.includes(-1)) return null;
  const seen = new Set<string>();
  return lines.slice(1).flatMap((text, index) => {
    if (!text.trim()) return [];
    const values = cells(text);
    const [name, email, role] = at.map((column) => values[column] ?? "");
    const row = { line: index + 2, name, email, role: role.toLowerCase() };
    const parsed = createUserRequestDtoSchema.safeParse(row);
    let state: RosterRowDto["state"] = "new";
    let reason: string | null = null;
    if (!parsed.success) {
      state = "invalid";
      const field = parsed.error.issues[0]?.path[0];
      reason =
        field === "email"
          ? "The email is not valid."
          : field === "role"
            ? "The role must be member, ebmb or admin."
            : "The name is missing or too long.";
    } else if (seen.has(parsed.data.email)) {
      state = "invalid";
      reason = "This email is on an earlier line.";
    } else {
      seen.add(parsed.data.email);
      if (emailTaken(parsed.data.email)) state = "existing";
    }
    return [{ ...row, state, reason }];
  });
}

export const mockRosterPreview = adminOnly(async (request, { requestId }) => {
  const rows = readRoster(rosterRequestDtoSchema.parse(await body(request)).csv);
  return rows
    ? Response.json(rosterPreviewDtoSchema.parse({ rows }))
    : fail(400, "invalid_request", requestId);
});

export const mockRosterSave = adminOnly(async (request, { requestId, account }) => {
  // Read again: the browser's preview is never trusted.
  const rows = readRoster(rosterRequestDtoSchema.parse(await body(request)).csv);
  if (!rows) return fail(400, "invalid_request", requestId);
  const fresh = rows.filter((row) => row.state === "new");
  for (const row of fresh) {
    const input = createUserRequestDtoSchema.parse(row);
    adminState().users.unshift(newUser(input.name, input.email, input.role));
    record(nameOf(account), "create account", input.email);
  }
  return Response.json(
    rosterResultDtoSchema.parse({
      created: fresh.length,
      existing: rows.filter((row) => row.state === "existing").length,
      invalid: rows.filter((row) => row.state === "invalid"),
    }),
  );
});

// Audit log and unanswered questions -----------------------------------------

export const mockListAudit = adminOnly(async (request) => {
  const filter = auditQueryDtoSchema.parse(query(request));
  const found = adminState()
    .audit.filter(
      (event) =>
        has(event.actor ?? "system", filter.actor) &&
        (!filter.action || event.action === filter.action) &&
        // Whole days, in UTC.
        (!filter.from || event.time.slice(0, 10) >= filter.from) &&
        (!filter.to || event.time.slice(0, 10) <= filter.to),
    )
    .sort((a, b) => b.time.localeCompare(a.time));
  return Response.json(auditListDtoSchema.parse(paged(found, filter)));
});

export const mockListUnanswered = adminOnly(async (request) => {
  const page = Math.max(1, Number(url(request).searchParams.get("page")) || 1);
  return Response.json(
    unansweredListDtoSchema.parse(paged(adminState().unanswered, { page, pageSize: 20 })),
  );
});
