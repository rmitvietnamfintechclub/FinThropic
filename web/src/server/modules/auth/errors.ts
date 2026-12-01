import "server-only";

/** Not signed in (401 unauthorized) or signed in without the right role (403 forbidden). */
export class AuthError extends Error {
  readonly status: 401 | 403;
  readonly code: "unauthorized" | "forbidden";

  constructor(status: 401 | 403) {
    super(status === 401 ? "not signed in" : "role not allowed");
    this.name = "AuthError";
    this.status = status;
    this.code = status === 401 ? "unauthorized" : "forbidden";
  }
}
