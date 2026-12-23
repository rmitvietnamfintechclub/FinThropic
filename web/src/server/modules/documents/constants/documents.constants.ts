import "server-only";
import type { Role } from "@/server/modules/auth";

export const MAX_FILES_PER_BATCH = 20;
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
/** The private bucket of 20261210130229_documents_bucket.sql. */
export const DOCUMENTS_BUCKET = "documents";
/**
 * `storage_path` of a document indexed straight from Drive (ADR 0038): a marker, not a Storage key.
 * There is no object to delete for it.
 */
export const DRIVE_MARKER_PREFIX = "drive:";
/** GitHub's "create a workflow dispatch event" for the ingest worker (ADR 0042). */
export const INGEST_WORKFLOW_URL =
  "https://api.github.com/repos/rmitvietnamfintechclub/FinThropic/actions/workflows/ingest.yml/dispatches";
export const ACCESS_LEVELS = ["member", "ebmb"] as const;
export const CITATION_ALLOWED_ROLES: Role[] = ["member", "ebmb", "admin"];
export const DEFAULT_DOCX_SECTION = "Start of document";
