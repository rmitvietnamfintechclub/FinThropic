import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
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

  it("shows table rows as a table and leaves the text around them as it was", async () => {
    open({
      available: true,
      documentName: "Budget",
      place: { type: "xlsx", sheet: "Events", row: 2 },
      passage: "[Events, rows 2-3]\nName | Cost\nHackathon | 2,000,000\nPaid by the club.",
    });
    const table = await screen.findByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(2);
    expect(within(table).getByRole("cell", { name: "2,000,000" })).toBeInTheDocument();
    expect(within(table).queryAllByRole("columnheader")).toHaveLength(0);
    expect(screen.getByText("Paid by the club.")).toBeInTheDocument();
  });

  it("shows a passage without rows as plain text, line breaks kept", async () => {
    open({
      available: true,
      documentName: "Rules",
      place: { type: "pdf", page: 1 },
      passage: "First line\nSecond line",
    });
    expect((await screen.findByRole("blockquote")).textContent).toBe("First line\nSecond line");
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("shows nothing about a refused source, even if the reply carries it", async () => {
    open({ available: false, documentName: "Secret name", passage: "Secret text" });
    await screen.findByText("Access unavailable");
    expect(screen.queryByText(/Secret/)).toBeNull();
  });
});

describe("CitationViewer with the text around the passage (#409)", () => {
  /** Opens a source whose passage is the part between « and » in the text. */
  function openInContext(marked: string, extra: object = {}) {
    const passageStart = marked.indexOf("«");
    const passageEnd = marked.indexOf("»") - 1;
    const text = marked.replace(/[«»]/g, "");
    const passage = text.slice(passageStart, passageEnd);
    open({
      available: true,
      documentName: "Handbook",
      place: { type: "pdf", page: 12 },
      passage,
      context: { text, passageStart, passageEnd },
      ...extra,
    });
    return { text, passage };
  }
  const marks = () => screen.getAllByRole("mark").map((mark) => mark.textContent);

  it("shows the page and highlights exactly the passage (TC1)", async () => {
    const { passage } = openInContext("Before it.\n«The team helps.\nIt meets weekly.» After it.");
    const quote = await screen.findByRole("blockquote");
    expect(marks()).toEqual([passage]);
    expect(quote).toHaveTextContent(/^Before it\..*After it\.$/);
    expect(
      screen.getByText("Cited passage, highlighted in the text around it"),
    ).toBeInTheDocument();
  });

  it("highlights only the cited cells when the passage starts and ends inside a table", async () => {
    openInContext("Costs\nName | Cost\nHack«athon | 2,000,000\nTalk» | 500,000\nPaid by the club.");
    const table = await screen.findByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(within(table).getByRole("cell", { name: /Hack.*athon/ })).toBeInTheDocument();
    expect(marks()).toEqual(["athon", "2,000,000", "Talk"]);
  });

  it("highlights across the text and the table around it", async () => {
    openInContext("Intro. «Costs\nName | Cost\nTalk | 500,000\nPaid» by the club.");
    await screen.findByRole("table");
    expect(marks()).toEqual(["Costs", "Name", "Cost", "Talk", "500,000", "Paid"]);
  });

  it("says once where the passage starts and ends, for a screen reader", async () => {
    openInContext("Intro. «Costs\nName | Cost\nPaid» by the club.");
    const quote = await screen.findByRole("blockquote");
    expect(quote.textContent).toBe(
      "Intro. Start of the cited passage. CostsNameCostPaid End of the cited passage. by the club.",
    );
  });

  it("shows the passage alone, not highlighted, when the server sends no context", async () => {
    openInContext("Before. «The passage.» After.", { context: undefined });
    expect((await screen.findByRole("blockquote")).textContent).toBe("The passage.");
    expect(screen.getByText("Cited passage")).toBeInTheDocument();
    expect(screen.queryByRole("mark")).toBeNull();
  });

  it("shows no text around a refused source, even if the reply carries it", async () => {
    openInContext("Secret before. «Secret text.» Secret after.", { available: false });
    await screen.findByText("Access unavailable");
    expect(screen.queryByText(/Secret/)).toBeNull();
    expect(screen.queryByRole("mark")).toBeNull();
  });

  describe("scrolling", () => {
    /** Gives the panel a height of 500 px and the highlight a place in it. */
    function layOut(mark: { top: number; bottom: number }) {
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
        this: HTMLElement,
      ) {
        const box = this.tagName === "MARK" ? mark : { top: 100, bottom: 600 };
        return new DOMRect(0, box.top, 300, box.bottom - box.top);
      });
    }
    const panel = () => screen.getByRole("region", { name: "Source text" });
    afterEach(() => vi.restoreAllMocks());

    it("brings a passage further down into view, with some text above it", async () => {
      layOut({ top: 1600, bottom: 1700 });
      openInContext("Long before. «The passage.» After.");
      await screen.findByRole("mark");
      // Its top was 1500 px below the top of the panel; a fifth of the panel stays above it.
      expect(panel().scrollTop).toBe(1400);
    });

    it("does not move when the whole passage is already in view", async () => {
      layOut({ top: 300, bottom: 400 });
      openInContext("Before. «The passage.» After.");
      await screen.findByRole("mark");
      expect(panel().scrollTop).toBe(0);
    });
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
