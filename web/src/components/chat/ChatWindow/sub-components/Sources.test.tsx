import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Sources } from "./Sources";

afterEach(cleanup);

const cite = (number: number, documentName: string, page?: number) => ({
  number,
  chunkId: `00000000-0000-4000-8000-00000000000${number}`,
  documentName,
  ...(page ? { page } : {}),
});

describe("Sources", () => {
  it("puts places in one document, and its PDF and Word copies, on one line", () => {
    render(
      <Sources
        citations={[cite(1, "Guide.docx"), cite(2, "Guide.pdf", 1), cite(3, "Pack.pdf", 13)]}
        onCite={vi.fn()}
      />,
    );
    const rows = within(screen.getByRole("list", { name: "Sources" })).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Guide");
    expect(within(rows[0]).getAllByRole("button")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "3 sources" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  it("folds more than three documents under one line, and opens on a press", () => {
    const onCite = vi.fn();
    const citations = [1, 2, 3, 4].map((n) => cite(n, `File ${n}.pdf`, n));
    render(<Sources citations={citations} onCite={onCite} />);
    expect(screen.queryByRole("list", { name: "Sources" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "4 sources" }));
    fireEvent.click(screen.getByRole("button", { name: "[4] File 4.pdf, page 4" }));
    expect(onCite).toHaveBeenCalledWith(citations[3]);
  });

  it("marks the place whose source is open", () => {
    render(<Sources citations={[cite(1, "A.pdf", 2)]} openNumber={1} onCite={vi.fn()} />);
    expect(screen.getByRole("button", { name: "[1] A.pdf, page 2" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });
});
