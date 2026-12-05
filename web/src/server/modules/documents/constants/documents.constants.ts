import "server-only";
import type { Role } from "@/server/modules/auth";

export const MAX_FILES_PER_BATCH = 20;
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const ACCESS_LEVELS = ["member", "ebmb"] as const;
export const CITATION_ALLOWED_ROLES: Role[] = ["member", "ebmb", "admin"];
export const DEFAULT_DOCX_SECTION = "Start of document";
