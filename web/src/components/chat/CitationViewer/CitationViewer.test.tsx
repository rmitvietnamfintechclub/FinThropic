import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useChatStore } from "@/stores/chat.store";
import { CitationViewer } from "./index";

const { loadPage } = vi.hoisted(() => ({ loadPage: vi.fn() }));
vi.mock("@/utils/loadPage", () => ({ loadPage }));

const CHUNK = "00000000-0000-4000-8000-000000000001";

function open(body: object) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(body)),
  );
  render(<CitationViewer />);
  act(() => useChatStore.getState().openCitation({ chunkId: CHUNK, number: 1 }));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useChatStore.getState().closeCitation();
});

describe("CitationViewer", () => {
  it.each([
    [{ type: "pdf", page: 12 }, "PDF. Page 12"],
    [{ type: "docx", section: "4.2" }, "Word document. Section 4.2"],
    [{ type: "xlsx", sheet: "Events", row: 18 }, "Excel workbook. Sheet Events, row 18"],
    [{ type: "csv", row: 7 }, "CSV file. Row 7"],
  ])("shows the cited place %o", async (place, words) => {
    open({ available: true, documentName: "Sample file", place, passage: "Sample passage" });
    await screen.findByText(words);
    expect(screen.getByText("Sample passage")).toBeInTheDocument();
  });

  it("shows nothing about a refused source, even if the reply carries it", async () => {
    open({ available: false, documentName: "Secret name", passage: "Secret text" });
    await screen.findByText("Access unavailable");
    expect(screen.queryByText(/Secret/)).toBeNull();
  });
});

describe("CitationViewer with an ended session", () => {
  it("opens sign-in", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: "unauthenticated" }, { status: 401 })),
    );
    render(<CitationViewer />);
    act(() => useChatStore.getState().openCitation({ chunkId: CHUNK, number: 1 }));
    await waitFor(() => expect(loadPage).toHaveBeenCalledWith("/sign-in"));
  });
});
