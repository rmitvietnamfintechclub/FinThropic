import "server-only";
import type { UserDto } from "@/contracts/accounts.dto";
import type { AuditEventDto } from "@/contracts/audit.dto";
import type { DocumentDto } from "@/contracts/documents.dto";
import { nameOf } from "./accountStore";
import { mockAccounts } from "./config";

// TEMPORARY MOCK DATA for the admin screens, in memory: it empties when the dev server restarts or
// at /api/mock/reset. Every document and person is made up (the repository is public);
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
  ): UserDto => ({
    id: crypto.randomUUID(),
    name,
    email,
    role,
    status,
    semester: "2026C",
    lastSignInAt,
    createdAt: ago(120),
  });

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

  /** An event on a day, `days` back, at a clock time, so several fall on the same day. */
  const event = (
    days: number,
    clock: string,
    action: string,
    target: string,
    actor: string | null = "Sample Admin",
    targets?: string[],
  ): AuditEventDto => {
    const actorRole = actor === null ? null : actor === "Sample Admin" ? "admin" : "ebmb";
    const [hours, minutes] = clock.split(":").map(Number);
    const when = new Date();
    when.setDate(when.getDate() - days);
    when.setHours(hours, minutes, 0, 0);
    return {
      id: crypto.randomUUID(),
      actor,
      actorRole,
      action,
      target: targets ? `${targets.length} files` : target,
      ...(targets ? { targets } : {}),
      time: when.toISOString(),
    };
  };

  /** Made-up file names for a batch upload: `Name 01.pdf`, `Name 02.pdf` and so on. */
  const batch = (name: string, count: number, extension = "pdf") =>
    Array.from(
      { length: count },
      (_, index) => `${name} ${String(index + 1).padStart(2, "0")}.${extension}`,
    );

  // Some days have one event, some several, one a burst of uploads minutes apart, and some
  // uploads send several files at once. Newest first.
  const audit = [
    event(1, "17:55", "upload", "", "Sample Admin", [
      "Sample Club Handbook.pdf",
      "Sample Club Charter.docx",
      "Sample Event Budget.xlsx",
      "Sample Equipment List.csv",
      "Báo cáo tổng kết năm học 2025-2026.pdf",
      "Sample Planning Notes.docx",
    ]),
    event(1, "17:42", "upload", "Quy định mẫu của câu lạc bộ.pdf"),
    event(1, "16:05", "level change", "Sample Event Budget.xlsx"),
    event(1, "15:20", "upload", "Báo cáo tài chính quý 3.xlsx", "Nguyễn Văn Mẫu"),
    event(1, "14:30", "delete document", "Old Draft Charter.docx"),
    event(1, "11:12", "create account", "new.member@example.com"),
    event(1, "09:48", "role change", "van.mau@example.com"),
    event(1, "09:15", "upload", "Sample Meeting Notes.docx", "Nguyễn Văn Mẫu"),
    event(2, "18:03", "upload", "Sample Planning Notes.docx"),
    event(2, "12:00", "upload", "", "Nguyễn Văn Mẫu", batch("Meeting minutes 2026", 14, "docx")),
    event(2, "13:27", "level change", "Sample Club Handbook.pdf"),
    event(2, "10:05", "deactivate", "expired.account@example.com", null),
    event(2, "08:30", "reactivated", "thi.thu@example.com"),
    event(3, "15:00", "upload", "Sample Equipment List.csv"),
    event(4, "17:40", "upload", "", "Sample Admin", [
      "Danh sách thành viên ban chấp hành năm học 2026-2027.xlsx",
      "Quy chế hoạt động.pdf",
      "Sample Event Budget.xlsx",
    ]),
    event(4, "17:20", "create account", "treasurer@example.com"),
    event(4, "17:10", "role change", "treasurer@example.com"),
    event(4, "16:55", "upload", "Danh sách thành viên ban chấp hành năm học 2026-2027.xlsx"),
    event(4, "12:00", "delete document", "Duplicate Event Budget.xlsx", "Nguyễn Văn Mẫu"),
    event(4, "09:30", "level change", "Danh sách thành viên ban chấp hành năm học 2026-2027.xlsx"),
    event(6, "14:14", "create account", "invited.person@example.com"),
    event(6, "11:00", "upload", "Sample Event Budget.xlsx"),
    event(7, "10:00", "reactivated", "former.member@example.com", null),
    event(9, "16:40", "upload", "Newsletter 01.pdf"),
    event(9, "16:35", "upload", "Newsletter 02.pdf"),
    event(9, "16:30", "upload", "Newsletter 03.pdf"),
    event(9, "16:25", "upload", "Newsletter 04.pdf"),
    event(9, "16:20", "upload", "Newsletter 05.pdf"),
    event(9, "16:15", "upload", "Newsletter 06.pdf"),
    event(12, "09:00", "level change", "Sample Meeting Notes.docx"),
    event(15, "13:10", "delete document", "Sample Planning Notes (copy).docx"),
    event(15, "13:05", "upload", "Sample Planning Notes.docx"),
    event(20, "15:45", "role change", "thi.thu@example.com"),
    event(25, "10:20", "create account", "thi.thu@example.com"),
    event(25, "10:15", "create account", "van.mau@example.com"),
    event(40, "12:00", "deactivate", "former.member@example.com"),
    event(41, "12:00", "role change", "van.mau@example.com"),
  ];

  return {
    documents,
    batches: new Map(),
    users,
    audit,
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

/** Deactivated on the accounts screen. The next request is refused, whatever the cookie says. */
export const isDeactivated = (email: string) =>
  adminState().users.some((user) => user.email === email && user.status === "deactivated");

/** One event; several targets, such as a batch upload, make a single event listing them all. */
export function record(actor: string, action: string, target: string | string[]): void {
  const many = Array.isArray(target) && target.length > 1;
  adminState().audit.unshift({
    id: crypto.randomUUID(),
    actor,
    // Only an Admin changes anything on the admin screens.
    actorRole: "admin",
    action,
    target: many ? `${target.length} files` : Array.isArray(target) ? (target[0] ?? null) : target,
    ...(many ? { targets: target } : {}),
    time: new Date().toISOString(),
  });
}

export function startIndexing(document: MockDocument, position = 0): void {
  document.status = "processing";
  document.error = null;
  document.doneAt = Date.now() + mockIndexing.perFileMs * (position + 1);
}
