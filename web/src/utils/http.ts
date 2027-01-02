import type { z } from "zod";

// The only place that calls fetch from the browser. Services use this, components never do.
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** From the Retry-After header, in seconds (429 responses). */
    readonly retryAfterSeconds?: number,
    /** The id a member can quote when reporting a problem. */
    readonly requestId?: string,
    /** The code in the body, such as `password_refused` (docs/ENDPOINTS.md). Set by getJson. */
    readonly code?: string,
  ) {
    super(message);
  }
}

export class ContractError extends Error {
  constructor(readonly path: string) {
    super(`Response from ${path} does not match its contract`);
  }
}

function errorCode(body: unknown): string | undefined {
  if (typeof body !== "object" || body === null || !("error" in body)) return undefined;
  return typeof body.error === "string" ? body.error : undefined;
}

// TypeScript types are erased at build time, so a cast checks nothing. Every response is parsed with
// its contract schema: unknown fields are dropped, a wrong type throws ContractError. Any status
// outside 2xx throws HttpError, so a failed action can never look done.
export async function getJson<S extends z.ZodType>(
  path: string,
  schema: S,
  init?: RequestInit,
  /** Only for a route whose 503 is an answer in the same shape, such as the health check. */
  { bodyOn503 = false }: { bodyOn503?: boolean } = {},
): Promise<z.output<S>> {
  const headers = new Headers(init?.headers);
  headers.set("Accept", "application/json");
  const response = await fetch(path, { ...init, headers });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok && !(bodyOn503 && response.status === 503)) {
    const retryAfter = Number(response.headers.get("retry-after"));
    throw new HttpError(
      response.status,
      `Request to ${path} failed`,
      retryAfter > 0 ? retryAfter : undefined,
      response.headers.get("x-request-id") ?? undefined,
      errorCode(body),
    );
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new ContractError(path);
  return parsed.data;
}

/**
 * For replies the caller reads itself, such as a stream. A status outside 2xx throws HttpError with
 * the request id; the caller must still parse the body with a contract.
 */
export async function fetchOk(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(path, init);
  if (!response.ok) {
    const retryAfter = Number(response.headers.get("retry-after"));
    throw new HttpError(
      response.status,
      `Request to ${path} failed`,
      retryAfter > 0 ? retryAfter : undefined,
      response.headers.get("x-request-id") ?? undefined,
    );
  }
  return response;
}

/** The lines of a streamed text reply, each as soon as it is complete. Empty lines are skipped. */
export async function* readLines(response: Response): AsyncGenerator<string> {
  const reader = response.body?.getReader();
  if (!reader) return;
  const decoder = new TextDecoder();
  let rest = "";
  for (;;) {
    const { done, value } = await reader.read();
    rest += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const lines = rest.split("\n");
    rest = done ? "" : (lines.pop() ?? "");
    for (const line of lines) if (line.trim()) yield line;
    if (done) return;
  }
}

/** Sends a file straight to Storage at its signed URL: it never passes through our server. */
export async function putFile(url: string, file: Blob): Promise<void> {
  const response = await fetch(url, { method: "PUT", body: file });
  if (!response.ok) throw new HttpError(response.status, "Upload failed");
}

/** "?a=1&b=2" from the values that are set. */
export function queryString(values: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined && value !== "") query.set(name, String(value));
  }
  const text = query.toString();
  return text ? `?${text}` : "";
}
