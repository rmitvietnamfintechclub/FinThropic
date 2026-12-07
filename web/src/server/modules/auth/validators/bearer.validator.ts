import "server-only";

const BEARER = /^Bearer\s+(\S+)$/i;

/** The token from "Authorization: Bearer <token>", or null when the header is missing or malformed. */
export function readBearerToken(request: Pick<Request, "headers">): string | null {
  const header = request.headers.get("authorization");
  if (!header) return null;
  return BEARER.exec(header.trim())?.[1] ?? null;
}
