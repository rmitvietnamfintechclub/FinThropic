import { describe, expect, it, vi } from "vitest";
import { GitHubWorkerStarter } from "./workerStarter.repository";

describe("GitHubWorkerStarter", () => {
  it("asks GitHub to run the ingest workflow on main", async () => {
    const send = vi.fn(async () => new Response(null, { status: 204 }));
    await new GitHubWorkerStarter(() => "token", send).start();
    expect(send).toHaveBeenCalledWith(
      expect.stringMatching(/\/workflows\/ingest\.yml\/dispatches$/),
      expect.objectContaining({ method: "POST", body: JSON.stringify({ ref: "main" }) }),
    );
  });

  it("does nothing without a token", async () => {
    const send = vi.fn();
    await new GitHubWorkerStarter(() => undefined, send).start();
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    ["refuses", async () => new Response(null, { status: 403 })],
    ["cannot be reached", () => Promise.reject(new Error("offline"))],
  ])("does not fail the upload when GitHub %s", async (_, send) => {
    await expect(new GitHubWorkerStarter(() => "token", send).start()).resolves.toBeUndefined();
  });
});
