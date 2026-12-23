import "server-only";
import { getEnv } from "@/server/config/env";
import { logger } from "@/server/utils/logger";
import { INGEST_WORKFLOW_URL } from "../constants/documents.constants";
import type { WorkerStarter } from "../interfaces/documents.interface";

/** Starts `.github/workflows/ingest.yml` now. Without the token, its schedule finds the files. */
export class GitHubWorkerStarter implements WorkerStarter {
  constructor(
    private readonly token: () => string | undefined = () => getEnv().INGEST_DISPATCH_TOKEN,
    private readonly send: typeof fetch = (...request) => fetch(...request),
  ) {}

  async start(): Promise<void> {
    const token = this.token();
    if (!token) return;
    try {
      const response = await this.send(INGEST_WORKFLOW_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
        body: JSON.stringify({ ref: "main" }),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    } catch (error) {
      logger.warn("ingest worker not started, its schedule will find the files", {
        reason: error instanceof Error ? error.message : "unknown",
      });
    }
  }
}
