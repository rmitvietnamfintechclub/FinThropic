import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DocumentManager } from "./index";

const document = (n: number) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  name: `Sample ${n}.pdf`,
  fileType: "pdf",
  accessLevel: "member",
  status: "ready",
  owner: "Sample Admin",
  error: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  academicYear: "2026",
  effectiveDate: null,
  isCurrent: true,
  supersedes: null,
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("DocumentManager", () => {
  it("goes back to page 1 after deleting the only row of page 2", async () => {
    let total = 21;
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (url, init) => {
        if (init?.method === "DELETE") {
          total = 20;
          return new Response(null, { status: 204 });
        }
        const page = Number(new URL(String(url), "http://test").searchParams.get("page"));
        const items = page === 1 ? [document(1)] : total === 21 ? [document(21)] : [];
        return Response.json({ items, page, pageSize: 20, total });
      }),
    );
    render(<DocumentManager />);
    fireEvent.click(await screen.findByRole("button", { name: "Next" }));
    fireEvent.click(await screen.findByRole("button", { name: "Actions for Sample 21.pdf" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete document" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete document" }));
    expect(await screen.findByText("Sample 1.pdf")).toBeInTheDocument();
  });
});
