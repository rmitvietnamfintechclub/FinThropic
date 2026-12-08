// The tests from the review of PR #290 (comment of 1 December), one per screen bug. One case is
// left out: the unanswered questions list. The first review asked to keep that data out of the
// contracts until a decision, so the screen now has no list that could become empty.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AccountManager } from "@/components/accounts/AccountManager";
import { AuditLog } from "@/components/audit/AuditLog";
import { ChatWindow } from "@/components/chat/ChatWindow";
import { DocumentManager } from "@/components/documents/DocumentManager";
import { UploadBatch } from "@/components/documents/UploadBatch";
import { useChatStore } from "@/stores/chat.store";

vi.mock("@/utils/loadPage", () => ({ loadPage: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const pause = () => new Promise((resolve) => setTimeout(resolve, 50));
const noContent = () => new Response(null, { status: 204 });
const pageParam = (url: string) =>
  Number(new URL(url, "http://localhost").searchParams.get("page") ?? 1);

const rows = {
  accounts: (n: number) => ({
    id: id(n),
    name: `Row ${n}.`,
    email: `row${n}@example.com`,
    role: "member",
    status: "active",
    semester: "2026C",
    lastSignInAt: null,
    createdAt: "2026-09-01T00:00:00Z",
  }),
  audit: (n: number) => ({
    id: id(n),
    actor: "Admin",
    action: "upload",
    target: `Row ${n}.`,
    time: "2026-12-01T00:00:00Z",
  }),
  documents: (n: number) => ({
    id: id(n),
    name: `Row ${n}.`,
    fileType: "pdf",
    accessLevel: "ebmb",
    status: "ready",
    owner: "Admin",
    error: null,
    createdAt: "2026-12-01T00:00:00Z",
    academicYear: "2026",
    effectiveDate: null,
    isCurrent: true,
    supersedes: null,
  }),
};

describe("1. a page that becomes empty", () => {
  it("documents: deleting the only row of page 2 shows rows again", async () => {
    const all = Array.from({ length: 21 }, (_, i) => rows.documents(i + 1));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === "DELETE") {
          all.pop();
          return noContent();
        }
        const page = pageParam(url);
        const items = all.slice((page - 1) * 20, page * 20);
        return Response.json({ items, page, pageSize: 20, total: all.length });
      }),
    );
    render(<DocumentManager />);
    fireEvent.click(await screen.findByRole("button", { name: /next/i }));
    await screen.findByText(/Page 2 of 2/);
    fireEvent.click(screen.getAllByRole("button", { name: "Actions for Row 21." })[0]);
    fireEvent.click(await screen.findByRole("menuitem", { name: /delete/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete document" }));
    expect((await screen.findAllByText("Row 1.")).length).toBeGreaterThan(0);
  });

  it.each([
    ["accounts", rows.accounts, AccountManager],
    ["audit log", rows.audit, AuditLog],
  ])("%s: an empty page 2 goes back to rows", async (_, row, Screen) => {
    // The list shrank between the two requests: page 2 no longer exists.
    let shrunk = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/account") {
          return Response.json({ name: "Admin", email: "admin@example.com", role: "admin" });
        }
        const page = pageParam(url);
        if (page === 2) shrunk = true;
        const items = page === 1 ? Array.from({ length: 20 }, (_, i) => row(i + 1)) : [];
        return Response.json({ items, page, pageSize: 20, total: shrunk ? 20 : 21 });
      }),
    );
    render(<Screen />);
    fireEvent.click(await screen.findByRole("button", { name: /next/i }));
    await waitFor(() => expect(shrunk).toBe(true));
    await pause();
    expect(screen.queryAllByText("Row 1.").length).toBeGreaterThan(0);
  });
});

/** A batch of one file. `fail` names the request that fails the first time. */
function uploadServer(fail: "mark" | "transfer") {
  const calls: string[] = [];
  let failures = 1;
  const failOnce = () => (failures-- > 0 ? new Response("no", { status: 500 }) : noContent());
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (url.startsWith("https://storage")) return fail === "transfer" ? failOnce() : noContent();
      if (url.endsWith("/uploaded")) return fail === "mark" ? failOnce() : noContent();
      if (url.endsWith("/retry")) return noContent();
      if (url.endsWith("/batches")) {
        const file = {
          name: "a.pdf",
          documentId: id(1),
          uploadUrl: "https://storage.example/a",
          duplicateOf: null,
        };
        return Response.json({ batchId: id(900), files: [file] });
      }
      if (url.includes("/batches/")) return Response.json({ batchId: id(900), files: [] });
      return Response.json({ items: [], page: 1, pageSize: 100, total: 0 });
    }),
  );
  return (start: string) => calls.filter((call) => call.startsWith(start));
}

function startUpload() {
  render(<UploadBatch />);
  fireEvent.change(screen.getByLabelText("Choose files", { selector: "input" }), {
    target: { files: [new File(["x"], "a.pdf")] },
  });
  fireEvent.change(screen.getByLabelText("Academic year"), { target: { value: "2026" } });
  fireEvent.click(screen.getByRole("button", { name: /upload/i }));
}

describe("2. the server fails to mark the batch as uploaded", () => {
  it("lets the admin send the mark again, without creating a second batch", async () => {
    const sent = uploadServer("mark");
    startUpload();
    const marks = () => sent("POST /api/documents/batches/").length;
    await waitFor(() => expect(marks()).toBe(1));
    await pause();
    const again = screen
      .queryAllByRole("button", { name: /retry|try again|upload/i })
      .find((button) => !button.hasAttribute("disabled"));
    expect(again, "an enabled button to try again").toBeDefined();
    fireEvent.click(again!);
    await waitFor(() => expect(marks()).toBe(2));
    expect(sent("POST /api/documents/batches").length - marks()).toBe(1);
  });
});

describe("3. a file that never reached storage", () => {
  it("is sent again by Retry", async () => {
    const sent = uploadServer("transfer");
    startUpload();
    fireEvent.click(await screen.findByRole("button", { name: "Retry a.pdf" }));
    await waitFor(() => expect(sent("PUT https://storage.example/a").length).toBe(2));
  });
});

describe("4. a question typed before the conversation is open", () => {
  const question = "My new question";

  function chatServer(conversation: () => Promise<Response>) {
    let asked = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.startsWith("/api/conversations/")) return conversation();
        asked += 1;
        return Response.json({
          text: "New answer",
          citations: [],
          outcome: "answered",
          requestId: "r",
        });
      }),
    );
    return () => asked;
  }

  const field = () => screen.getByLabelText<HTMLTextAreaElement>("Your question");

  function ask() {
    fireEvent.change(field(), { target: { value: question } });
    fireEvent.keyDown(field(), { key: "Enter" });
  }

  /** Either it was not sent and is still in the box, or it was sent and is still on screen. */
  function expectNotLost(asked: () => number) {
    if (asked() === 0) expect(field().value).toBe(question);
    else expect(screen.queryByText(question)).not.toBeNull();
  }

  const opened = () => Response.json({ id: id(7), title: "Old", turns: [] });

  it("is not lost while the conversation is loading", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const asked = chatServer(async () => {
      await gate;
      return opened();
    });
    render(<ChatWindow />);
    useChatStore.getState().show(id(7));
    await screen.findByText("Opening the conversation…");
    ask();
    await pause();
    release();
    await waitFor(() => expect(screen.queryByText("Opening the conversation…")).toBeNull());
    await pause();
    expectNotLost(asked);
  });

  it("is not lost when loading failed and the person presses Try again", async () => {
    let attempts = 0;
    const asked = chatServer(async () =>
      attempts++ === 0 ? new Response("no", { status: 500 }) : opened(),
    );
    render(<ChatWindow />);
    useChatStore.getState().show(id(7));
    await screen.findByText("We could not open this conversation.");
    ask();
    await pause();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(attempts).toBe(2));
    await pause();
    expectNotLost(asked);
  });
});
