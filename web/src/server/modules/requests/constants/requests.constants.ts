import "server-only";
import type { Role } from "@/server/modules/auth";

/** Who may send a request and read their own: anyone who may use the chat. */
export const REQUEST_ALLOWED_ROLES: Role[] = ["member", "ebmb", "admin"];

/** PostgreSQL's foreign key error: the document chosen on closing no longer exists. */
export const FOREIGN_KEY_VIOLATION = "23503";

/** PostgREST's answer to a page after the last one ("Requested range not satisfiable"). */
export const PAGE_PAST_THE_END = "PGRST103";
