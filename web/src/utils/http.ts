import type { z } from "zod";

// The only place that calls fetch from the browser. Services use this, components never do.
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** From the Retry-After header, in seconds (429 responses). */
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

export class ContractError extends Error {
  constructor(readonly path: string) {
    super(`Response from ${path} does not match its contract`);
  }
}

// TypeScript types are erased at build time, so a cast checks nothing. Every response is parsed with
// its contract schema: unknown fields are dropped, a wrong type throws ContractError.
export async function getJson<S extends z.ZodType>(
  path: string,
  schema: S,
  init?: RequestInit,
): Promise<z.output<S>> {
  const headers = new Headers(init?.headers);
  headers.set("Accept", "application/json");
  const response = await fetch(path, { ...init, headers });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok && response.status !== 503) {
    const retryAfter = Number(response.headers.get("retry-after"));
    throw new HttpError(
      response.status,
      `Request to ${path} failed`,
      retryAfter > 0 ? retryAfter : undefined,
    );
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new ContractError(path);
  return parsed.data;
}
