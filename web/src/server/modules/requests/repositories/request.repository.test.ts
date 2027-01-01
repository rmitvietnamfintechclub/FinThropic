import { describe, expect, it } from "vitest";
import { mayRead, type RequestRow, toDocumentRequest } from "./request.repository";

const row: RequestRow = {
  id: "11111111-1111-4111-8111-111111111111",
  question: "Q",
  note: null,
  asked_at: "2026-12-30T01:00:00+00:00",
  created_at: "2026-12-30T01:05:00+00:00",
  status: "done",
  taken_at: "2026-12-30T02:00:00+00:00",
  reason: "R",
  closed_at: "2026-12-30T03:00:00+00:00",
  requester: { user_id: "member-1", name: "Mai" },
  handler: { user_id: "admin-1", name: "Khanh" },
  document: { id: "22222222-2222-4222-8222-222222222222", name: "Board.pdf", access_level: "ebmb" },
};

describe("mayRead", () => {
  it.each([
    ["member", "member", true],
    ["member", "ebmb", false],
    ["ebmb", "ebmb", true],
    ["admin", "ebmb", true],
  ])("%s reading a %s document: %s", (role, level, allowed) => {
    expect(mayRead(role, level)).toBe(allowed);
  });
});

describe("toDocumentRequest", () => {
  it("maps the row to the contract shape", () => {
    expect(toDocumentRequest(row, { userId: "admin-1", role: "admin" })).toEqual({
      id: row.id,
      question: "Q",
      note: null,
      askedAt: row.asked_at,
      createdAt: row.created_at,
      status: "done",
      requester: { id: "member-1", name: "Mai" },
      handler: { id: "admin-1", name: "Khanh" },
      takenAt: row.taken_at,
      document: { id: "22222222-2222-4222-8222-222222222222", name: "Board.pdf" },
      reason: "R",
      closedAt: row.closed_at,
    });
  });

  it("hides a document the reader may not read, even its name", () => {
    expect(toDocumentRequest(row, { userId: "member-1", role: "member" }).document).toBeNull();
  });
});
