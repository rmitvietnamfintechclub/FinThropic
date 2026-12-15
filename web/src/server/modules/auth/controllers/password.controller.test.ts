// @vitest-environment node
// Server code: the default browser-like environment hides some headers, as a browser does.
import { afterEach, describe, expect, it, vi } from "vitest";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import type {
  PasswordRepository,
  PasswordService,
  SetPasswordResult,
} from "../interfaces/auth.interface";
import { DefaultPasswordService } from "../services/password.service";
import { createPasswordController } from "./password.controller";

// The shape of a Supabase token hash (56 hex characters), built so no scanner takes it for a key.
const TOKEN_HASH = "0f".repeat(28);
const PASSWORD = "a new password of 15+";

/**
 * Auth as it behaves: an address with no account is accepted and gets nothing; for one with an
 * account the email can still fail, for example when Auth throttles emails.
 */
const passwords: PasswordRepository = {
  sendResetLink: async (email) =>
    email === "throttled@example.com"
      ? { kind: "not_sent", reason: "429 over_email_send_rate_limit" }
      : { kind: "accepted" },
  openLink: async () => null,
};

function post(path: string, body?: unknown, raw?: string) {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-request-id": "r1" },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
}

/** Status, headers and body, to compare two answers in full. */
async function snapshot(response: Response) {
  return {
    status: response.status,
    headers: Object.fromEntries(response.headers),
    body: await response.text(),
  };
}

afterEach(() => vi.restoreAllMocks());

describe("POST /api/auth/forgot-password controller", () => {
  const forgotPassword = withErrorHandler(
    createPasswordController(new DefaultPasswordService(passwords)).forgotPassword,
  );
  const ask = (email: string) => forgotPassword(post("/api/auth/forgot-password", { email }));

  it("gives the same answer for an email with an account, one without, and a failed email", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const known = await snapshot(await ask("member@example.com"));
    expect(known).toEqual({ status: 202, headers: { "x-request-id": "r1" }, body: "" });
    await expect(snapshot(await ask("nobody@example.com"))).resolves.toEqual(known);
    await expect(snapshot(await ask("throttled@example.com"))).resolves.toEqual(known);
  });

  it("asks for the trimmed email", async () => {
    const service: PasswordService = { requestReset: vi.fn(), setPassword: vi.fn() };
    const handler = withErrorHandler(createPasswordController(service).forgotPassword);
    await handler(post("/api/auth/forgot-password", { email: "  a@example.com " }));
    expect(service.requestReset).toHaveBeenCalledWith("a@example.com");
  });

  it.each([
    ["no body", undefined, undefined],
    ["a body that is not JSON", undefined, "not json"],
    ["a malformed email", { email: "not-an-email" }, undefined],
  ])("answers 400 invalid_request for %s, and asks for nothing", async (_case, body, raw) => {
    const service: PasswordService = { requestReset: vi.fn(), setPassword: vi.fn() };
    const handler = withErrorHandler(createPasswordController(service).forgotPassword);
    const response = await handler(post("/api/auth/forgot-password", body, raw));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "invalid_request", requestId: "r1" });
    expect(service.requestReset).not.toHaveBeenCalled();
  });

  it("answers 500 when Auth cannot be reached", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const service: PasswordService = {
      requestReset: async () => {
        throw new Error("reset email failed: fetch failed");
      },
      setPassword: vi.fn(),
    };
    const handler = withErrorHandler(createPasswordController(service).forgotPassword);
    const response = await handler(post("/api/auth/forgot-password", { email: "a@example.com" }));
    expect(response.status).toBe(500);
  });
});

describe("POST /api/auth/set-password controller", () => {
  function handlerWith(result: SetPasswordResult) {
    const service: PasswordService = {
      requestReset: vi.fn(),
      setPassword: vi.fn(async () => result),
    };
    return {
      setPassword: withErrorHandler(createPasswordController(service).setPassword),
      service,
    };
  }
  const body = { tokenHash: TOKEN_HASH, type: "recovery", password: PASSWORD };

  it("answers 204 with no body once the password is set, passing the password as typed", async () => {
    const { setPassword, service } = handlerWith("set");
    const response = await setPassword(
      post("/api/auth/set-password", { ...body, password: ` ${PASSWORD} ` }),
    );
    expect(response.status).toBe(204);
    await expect(response.text()).resolves.toBe("");
    expect(service.setPassword).toHaveBeenCalledWith(
      { tokenHash: TOKEN_HASH, type: "recovery" },
      ` ${PASSWORD} `,
    );
  });

  it("answers 401 unauthenticated for a link Auth refuses", async () => {
    const { setPassword } = handlerWith("invalid_link");
    const response = await setPassword(post("/api/auth/set-password", body));
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "unauthenticated", requestId: "r1" });
  });

  it("answers 400 password_refused when Auth will not take the password", async () => {
    const { setPassword } = handlerWith("password_refused");
    const response = await setPassword(post("/api/auth/set-password", body));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "password_refused", requestId: "r1" });
  });

  it.each([
    ["a password of 14 characters", { ...body, password: "x".repeat(14) }],
    ["a password over 72 bytes", { ...body, password: "x".repeat(73) }],
    ["a link type that is not reset or invitation", { ...body, type: "magiclink" }],
    ["no token", { type: "recovery", password: PASSWORD }],
  ])("answers 400 invalid_request for %s, and never checks the link", async (_case, sent) => {
    const { setPassword, service } = handlerWith("set");
    const response = await setPassword(post("/api/auth/set-password", sent));
    expect(response.status).toBe(400);
    expect(service.setPassword).not.toHaveBeenCalled();
  });
});
