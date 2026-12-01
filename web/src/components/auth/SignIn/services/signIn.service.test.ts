import { afterEach, describe, expect, it, vi } from "vitest";
import { ContractError, HttpError } from "@/utils/http";
import { signIn } from "./signIn.service";

const REQUEST = { email: "name@example.com", password: "test-only-password" };

function answer(body: unknown, init?: ResponseInit) {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), init));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe("signIn service", () => {
  it("posts the email and password as JSON", async () => {
    const fetchMock = answer({ role: "member" });
    await signIn(REQUEST);
    const [path, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(path).toBe("/api/auth/sign-in");
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("content-type")).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual(REQUEST);
  });

  it("drops a field the contract does not name", async () => {
    answer({ role: "admin", token: "must-not-pass-through" });
    await expect(signIn(REQUEST)).resolves.toEqual({ role: "admin" });
  });

  it("rejects a wrong type", async () => {
    answer({ role: "owner" });
    await expect(signIn(REQUEST)).rejects.toBeInstanceOf(ContractError);
  });

  it("keeps the status and the Retry-After seconds of a refusal", async () => {
    answer({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": "300" } });
    const error = await signIn(REQUEST).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ status: 429, retryAfterSeconds: 300 });
  });
});
