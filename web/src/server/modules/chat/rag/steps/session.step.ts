import "server-only";
import type { Role } from "@/server/modules/auth";
import type { AccessLevel } from "@/server/modules/documents";
import type { RagContext, RagStep } from "../types";

/**
 * Map a server-verified Role to its document Access Level, matching `public.current_user_level()`
 * in migration 0005 (`member` -> `member`, `ebmb` and `admin` -> `ebmb`).
 */
export function roleToAccessLevel(role: Role): AccessLevel {
  switch (role) {
    case "member":
      return "member";
    case "ebmb":
    case "admin":
      return "ebmb";
  }
}

/**
 * Verify that the pipeline has an active server-verified Session and derive the caller's
 * Access Level from `session.role` alone (never from request input).
 *
 * Owner: AI/RAG 2. PBI-017.1 (#110).
 */
export const sessionStep: RagStep = {
  name: "session",
  async run(ctx: RagContext): Promise<RagContext> {
    const { session } = ctx;
    if (!session || !session.userId.trim() || !session.accessToken.trim()) {
      throw new Error("session step requires an active caller session with an access token");
    }
    return {
      ...ctx,
      accessLevel: roleToAccessLevel(session.role),
    };
  },
};
