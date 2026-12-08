import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UploadBatch } from "./index";

const BATCH = "00000000-0000-4000-8000-000000000001";
const FILE = "00000000-0000-4000-8000-000000000002";

/** A fake server. `fail` names the requests that fail, once each. */
function server(fail: string[]) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async (url, init) => {
      const path = String(url);
      const method = init?.method ?? "GET";
      const name =
        method === "PUT"
          ? "put"
          : path.endsWith("/uploaded")
            ? "uploaded"
            : path.endsWith("/retry")
              ? "retry"
              : method === "POST"
                ? "create"
                : path.includes("/batches/")
                  ? "status"
                  : "list";
      if (name !== "list" && name !== "status") calls.push(name);
      const failing = fail.indexOf(name);
      if (failing >= 0) {
        fail.splice(failing, 1);
        return Response.json({ error: "internal_error" }, { status: 500 });
      }
      if (name === "list") return Response.json({ items: [], page: 1, pageSize: 100, total: 0 });
      if (name === "create") {
        const file = { name: "a.pdf", documentId: FILE, uploadUrl: "https://storage.test/a" };
        return Response.json({ batchId: BATCH, files: [{ ...file, duplicateOf: null }] });
      }
      if (name === "status") return Response.json({ batchId: BATCH, files: [] });
      return new Response(null, { status: name === "put" ? 200 : 204 });
    }),
  );
  return calls;
}

function uploadOneFile() {
  render(<UploadBatch />);
  fireEvent.change(screen.getByLabelText("Choose files"), {
    target: { files: [new File(["x"], "a.pdf")] },
  });
  fireEvent.change(screen.getByLabelText("Academic year"), { target: { value: "2026" } });
  fireEvent.click(screen.getByRole("button", { name: "Upload 1 file" }));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("UploadBatch", () => {
  it("moves the focus to the academic year, described by what is wrong, when it is missing", async () => {
    const calls = server([]);
    render(<UploadBatch />);
    fireEvent.change(screen.getByLabelText("Choose files"), {
      target: { files: [new File(["x"], "a.pdf")] },
    });
    fireEvent.click(screen.getByRole("button", { name: "Upload 1 file" }));
    const year = screen.getByLabelText("Academic year");
    await waitFor(() => expect(year).toHaveFocus());
    expect(year).toHaveAttribute("aria-invalid", "true");
    expect(year).toHaveAccessibleDescription(
      expect.stringContaining("Enter an academic year or an effective date."),
    );
    expect(calls).toEqual([]);
  });

  it("keeps the batch when starting the indexing fails, and can send that again", async () => {
    const calls = server(["uploaded"]);
    uploadOneFile();
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await screen.findByText("Indexing");
    // The batch is not created again.
    expect(calls).toEqual(["create", "put", "uploaded", "uploaded"]);
  });

  it("sends the file again after a failed transfer, not only a retry", async () => {
    const calls = server(["put"]);
    uploadOneFile();
    fireEvent.click(await screen.findByRole("button", { name: "Retry a.pdf" }));
    await waitFor(() => expect(calls).toEqual(["create", "put", "uploaded", "put", "uploaded"]));
    await screen.findByText("Indexing");
  });

  it("sends one request when Retry is pressed twice before the reply", async () => {
    // Indexing failed: here the Retry button stays on screen until the server answers.
    const calls = server([]);
    const fake = globalThis.fetch;
    let answer: () => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (url, init) => {
        const path = String(url);
        if (path.includes("/batches/") && !init?.method) {
          const file = { documentId: FILE, status: "failed", error: "Could not be read." };
          return Response.json({ batchId: BATCH, files: [file] });
        }
        if (path.endsWith("/retry")) {
          calls.push("retry");
          await new Promise<void>((resolve) => (answer = resolve));
          return new Response(null, { status: 202 });
        }
        return fake(url, init);
      }),
    );
    uploadOneFile();
    // The statuses are asked after 1.5 seconds.
    const retry = await screen.findByRole("button", { name: "Retry a.pdf" }, { timeout: 4000 });
    fireEvent.click(retry);
    fireEvent.click(retry);
    expect(calls.filter((call) => call === "retry")).toHaveLength(1);
    answer();
  });
});
