import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "@/common/ui/toast/toastStore";
import { Markdown } from "./Markdown";

const writeText = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
  writeText.mockReset();
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
  vi.spyOn(toast, "show");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  toast.reset();
});

const FEES = [
  "| Role | Fee | Note |",
  "| --- | ---: | --- |",
  '| Member | 100,000 | Pays "early" [1] |',
  "| Thành viên | 200.000 đồng | Đóng phí [2] |",
].join("\n");

/** The cite function AnswerView passes: a button showing the marker. */
const cite = (number: number) => <button type="button">[{number}]</button>;

const copyButton = () => screen.getByRole("button", { name: "Copy as CSV" });

describe("MarkdownTable", () => {
  it("renders a 12-column table inside its own scroll region", () => {
    const columns = Array.from({ length: 12 }, (_, index) => `Column ${index + 1}`);
    const source = [
      `| ${columns.join(" | ")} |`,
      `| ${columns.map(() => "---").join(" | ")} |`,
      `| ${columns.map((_, index) => `value ${index + 1}`).join(" | ")} |`,
    ].join("\n");
    render(<Markdown source={source} />);

    const region = screen.getByRole("region", { name: "Table in the answer" });
    expect(region.className).toContain("overflow-x-auto");
    expect(region.className).toContain("max-w-full");
    const table = region.querySelector("table");
    expect(table).toBeTruthy();
    expect(table?.className).toContain("w-max");
    expect(screen.getAllByRole("columnheader")).toHaveLength(12);
    // The region alone scrolls: the box around it can shrink below the table's width.
    expect(region.parentElement?.className).toContain("min-w-0");
  });

  it("has a named copy button that is a 44 px target outside the scroll region", () => {
    render(<Markdown source={FEES} />);
    const button = copyButton();
    expect(button.className).toContain("min-h-11");
    expect(screen.getByRole("region").contains(button)).toBe(false);
  });

  it("copies the cells as CSV, header first, with citation markers as text", async () => {
    writeText.mockResolvedValue(undefined);
    render(<Markdown source={FEES} cite={cite} />);

    fireEvent.click(copyButton());

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText).toHaveBeenCalledWith(
      [
        "Role,Fee,Note",
        'Member,"100,000","Pays ""early"" [1]"',
        "Thành viên,200.000 đồng,Đóng phí [2]",
      ].join("\r\n"),
    );
    await waitFor(() =>
      expect(toast.show).toHaveBeenCalledWith(
        expect.objectContaining({ tone: "success", title: "Table copied as CSV" }),
      ),
    );
  });

  it("shows an error toast when the browser refuses the clipboard", async () => {
    writeText.mockRejectedValue(new DOMException("Denied", "NotAllowedError"));
    render(<Markdown source={FEES} />);

    fireEvent.click(copyButton());

    await waitFor(() =>
      expect(toast.show).toHaveBeenCalledWith(
        expect.objectContaining({ tone: "error", title: "Could not copy the table" }),
      ),
    );
    expect(toast.show).not.toHaveBeenCalledWith(expect.objectContaining({ tone: "success" }));
  });

  it("shows an error toast when there is no clipboard at all", async () => {
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    render(<Markdown source={FEES} />);

    fireEvent.click(copyButton());

    await waitFor(() =>
      expect(toast.show).toHaveBeenCalledWith(expect.objectContaining({ tone: "error" })),
    );
  });

  it("each table copies only its own cells", async () => {
    writeText.mockResolvedValue(undefined);
    render(<Markdown source={`| A |\n| - |\n| 1 |\n\n| B |\n| - |\n| 2 |`} />);

    fireEvent.click(screen.getAllByRole("button", { name: "Copy as CSV" })[1]);

    await waitFor(() => expect(writeText).toHaveBeenCalledWith("B\r\n2"));
  });
});
