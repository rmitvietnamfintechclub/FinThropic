import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UploadBatch } from "./index";

const BATCH = "00000000-0000-4000-8000-000000000001";
const id = (n: number) => `00000000-0000-4000-8000-00000000001${n}`;

type Transfer = { name: string; end: (ok: boolean) => void };

/** Two files. Every transfer waits until the test says how it ends. */
function server() {
  const calls: string[] = [];
  const transfers: Transfer[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async (url, init) => {
      const path = String(url);
      if (init?.method === "PUT") {
        const name = path.split("/").pop() ?? "";
        calls.push(`put ${name}`);
        return new Promise<Response>((resolve) =>
          transfers.push({
            name,
            end: (ok) => resolve(new Response(null, { status: ok ? 200 : 500 })),
          }),
        );
      }
      if (path.endsWith("/uploaded")) {
        calls.push("uploaded");
        return new Response(null, { status: 204 });
      }
      if (init?.method === "POST") {
        const files = ["a.pdf", "b.pdf"].map((name, n) => ({
          name,
          documentId: id(n),
          uploadUrl: `https://storage.test/${name}`,
          duplicateOf: null,
        }));
        return Response.json({ batchId: BATCH, files });
      }
      if (path.includes("/batches/")) return Response.json({ batchId: BATCH, files: [] });
      return Response.json({ items: [], page: 1, pageSize: 100, total: 0 });
    }),
  );
  /** Ends the oldest waiting transfer of a file. */
  const end = async (name: string, ok: boolean) => {
    const index = transfers.findIndex((transfer) => transfer.name === name);
    const [transfer] = transfers.splice(index, 1);
    await act(async () => transfer.end(ok));
  };
  return { calls, transfers, end };
}

function fillAndSend() {
  render(<UploadBatch />);
  fireEvent.change(screen.getByLabelText("Choose files"), {
    target: { files: [new File(["x"], "a.pdf"), new File(["yy"], "b.pdf")] },
  });
  fireEvent.change(screen.getByLabelText("Academic year"), { target: { value: "2026" } });
  fireEvent.click(screen.getByRole("button", { name: "Upload 2 files" }));
}

async function startUpload(transfers: Transfer[]) {
  fillAndSend();
  await waitFor(() => expect(transfers).toHaveLength(2));
}

const retry = (name: string) => screen.queryByRole("button", { name: `Retry ${name}` });
const marks = (calls: string[]) => calls.filter((call) => call === "uploaded").length;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("a batch of copies only", () => {
  it("sends nothing and does not say that files arrived", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (_url, init) =>
      init?.method === "POST"
        ? Response.json({
            batchId: BATCH,
            files: [
              { name: "a.pdf", documentId: null, uploadUrl: null, duplicateOf: "first.pdf" },
              { name: "b.pdf", documentId: null, uploadUrl: null, duplicateOf: "first.pdf" },
            ],
          })
        : Response.json({ items: [], page: 1, pageSize: 100, total: 0 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    fillAndSend();
    await waitFor(() => expect(screen.getAllByText(/The first copy is kept/)).toHaveLength(2));
    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/uploaded"))).toEqual([]);
  });
});

describe("retrying a transfer", () => {
  it("waits for the first upload to finish before it can be pressed", async () => {
    const { calls, transfers, end } = server();
    await startUpload(transfers);
    await end("a.pdf", false);
    // b.pdf is still on its way.
    expect(retry("a.pdf")).toBeNull();
    expect(marks(calls)).toBe(0);
    await end("b.pdf", true);
    await waitFor(() => expect(retry("a.pdf")).not.toBeNull());
    expect(marks(calls)).toBe(1);
  });

  it("marks the batch only after every retried file has arrived", async () => {
    const { calls, transfers, end } = server();
    await startUpload(transfers);
    await end("a.pdf", false);
    await end("b.pdf", false);
    await waitFor(() => expect(retry("b.pdf")).not.toBeNull());
    // Nothing arrived, so there was nothing to mark.
    expect(marks(calls)).toBe(0);

    fireEvent.click(retry("a.pdf")!);
    fireEvent.click(retry("b.pdf")!);
    await waitFor(() => expect(transfers).toHaveLength(2));
    await end("a.pdf", true);
    expect(marks(calls)).toBe(0);
    await end("b.pdf", true);
    await waitFor(() => expect(marks(calls)).toBe(1));
  });

  it("still marks the files that arrived when the last retry fails", async () => {
    const { calls, transfers, end } = server();
    await startUpload(transfers);
    await end("a.pdf", false);
    await end("b.pdf", false);
    await waitFor(() => expect(retry("b.pdf")).not.toBeNull());
    // Nothing arrived, so there was nothing to mark.
    expect(marks(calls)).toBe(0);

    fireEvent.click(retry("a.pdf")!);
    fireEvent.click(retry("b.pdf")!);
    await waitFor(() => expect(transfers).toHaveLength(2));
    await end("a.pdf", true);
    await end("b.pdf", false);
    await waitFor(() => expect(marks(calls)).toBe(1));
  });
});
