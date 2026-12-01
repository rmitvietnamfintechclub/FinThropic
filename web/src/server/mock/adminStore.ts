import "server-only";
import type { UserDto } from "@/contracts/accounts.dto";
import type { AuditEventDto } from "@/contracts/audit.dto";
import type { DocumentDto } from "@/contracts/documents.dto";
import type { UnansweredDto } from "@/contracts/unanswered.dto";
import { nameOf } from "./accountStore";
import { mockAccounts } from "./config";

// TEMPORARY MOCK DATA for the admin screens, in memory: it empties when the dev server restarts or
// at /api/mock/reset. Every document, person and question is made up (the repository is public);
// the only real accounts listed are the ones in the developer's own .env.local.

/** How long "indexing" takes in the mock. Tests set it to 0. */
export const mockIndexing = { perFileMs: 2500 };

export type MockDocument = DocumentDto & {
  size: number;
  /** Set while processing: when it finishes. */
  doneAt?: number;
  /** A name with "broken" fails the first time, so Retry can be tried. */
  willFail?: boolean;
};

interface AdminState {
  documents: MockDocument[];
  batches: Map<string, string[]>;
  users: UserDto[];
  audit: AuditEventDto[];
  unanswered: UnansweredDto[];
}

const holder = globalThis as typeof globalThis & { mockAdminState?: AdminState };

export const resetMockAdmin = () => {
  holder.mockAdminState = undefined;
};

const ago = (days: number, hours = 0) =>
  new Date(Date.now() - (days * 24 + hours) * 3_600_000).toISOString();

function seed(): AdminState {
  const document = (
    name: string,
    extra: Partial<MockDocument> & Pick<MockDocument, "fileType">,
    days: number,
  ): MockDocument => ({
    id: crypto.randomUUID(),
    name,
    size: 240_000,
    accessLevel: "member",
    status: "ready",
    owner: "Sample Admin",
    error: null,
    createdAt: ago(days),
    academicYear: "2026-2027",
    effectiveDate: null,
    isCurrent: true,
    supersedes: null,
    ...extra,
  });

  const oldHandbook = document(
    "Sample Club Handbook 2025.pdf",
    { fileType: "pdf", academicYear: "2025-2026", isCurrent: false },
    240,
  );
  const documents = [
    document(
      "Sample Club Handbook 2026.pdf",
      { fileType: "pdf", supersedes: { id: oldHandbook.id, name: oldHandbook.name } },
      20,
    ),
    document("Sample Club Charter.docx", { fileType: "docx" }, 25),
    document("Sample Event Budget.xlsx", { fileType: "xlsx", accessLevel: "ebmb" }, 9),
    document("Sample Equipment List.csv", { fileType: "csv" }, 8),
    document(
      "Sample Meeting Notes.docx",
      {
        fileType: "docx",
        accessLevel: "ebmb",
        status: "failed",
        error: "No text could be read from this file.",
      },
      2,
    ),
    document("Quy định mẫu của câu lạc bộ.pdf", { fileType: "pdf" }, 1),
    oldHandbook,
  ];

  const person = (
    name: string,
    email: string,
    role: UserDto["role"],
    lastSignInAt: string | null,
    status: UserDto["status"] = "active",
  ): UserDto => ({ id: crypto.randomUUID(), name, email, role, status, lastSignInAt });

  const users = [
    ...mockAccounts().map((account) =>
      person(nameOf(account), account.email, account.role, ago(0, 1)),
    ),
    person("Sample Admin", "sample.admin@example.com", "admin", ago(3)),
    person("Nguyễn Văn Mẫu", "van.mau@example.com", "ebmb", ago(1)),
    person("Trần Thị Thử", "thi.thu@example.com", "member", ago(6)),
    person("Invited Person", "invited.person@example.com", "member", null),
    person("Former Member", "former.member@example.com", "member", ago(90), "deactivated"),
  ];

  const event = (
    days: number,
    action: string,
    target: string,
    actor: string | null = "Sample Admin",
  ): AuditEventDto => ({ id: crypto.randomUUID(), actor, action, target, time: ago(days, 2) });

  const audit = [
    event(1, "upload", "Quy định mẫu của câu lạc bộ.pdf"),
    event(2, "upload", "Sample Meeting Notes.docx"),
    event(5, "level change", "Sample Event Budget.xlsx"),
    event(6, "create account", "invited.person@example.com"),
    event(40, "deactivate", "former.member@example.com"),
    event(41, "role change", "van.mau@example.com"),
  ];

  const question = (text: string, days: number): UnansweredDto => ({
    id: crypto.randomUUID(),
    question: text,
    askedAt: ago(days, 3),
  });

  return {
    documents,
    batches: new Map(),
    users,
    audit,
    unanswered: [
      question("What is the weather at the next club event?", 0),
      question("Câu lạc bộ có chỗ gửi xe không?", 2),
      question("clb co ho tro chi phi di lai khong", 4),
    ],
  };
}

export function adminState(): AdminState {
  holder.mockAdminState ??= seed();
  const state = holder.mockAdminState;
  // Move finished files on. Done when read, so no timer runs on the server.
  for (const document of state.documents) {
    if (document.status !== "processing" || (document.doneAt ?? 0) > Date.now()) continue;
    document.doneAt = undefined;
    if (document.willFail) {
      document.willFail = false;
      document.status = "failed";
      document.error = "No text could be read from this file.";
    } else {
      document.status = "ready";
      // #135: the older version is archived, never deleted.
      const older = state.documents.find((item) => item.id === document.supersedes?.id);
      if (older) older.isCurrent = false;
    }
  }
  return state;
}

export function record(actor: string, action: string, target: string): void {
  adminState().audit.unshift({
    id: crypto.randomUUID(),
    actor,
    action,
    target,
    time: new Date().toISOString(),
  });
}

export function startIndexing(document: MockDocument, position = 0): void {
  document.status = "processing";
  document.error = null;
  document.doneAt = Date.now() + mockIndexing.perFileMs * (position + 1);
}
