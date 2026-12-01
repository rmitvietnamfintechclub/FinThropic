import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { getEnv } from "@/server/config/env";
import { mockAccounts, type MockAccount } from "./config";

// Two signed cookies, so the mock needs no storage:
// - mock_session: who is signed in. Signing out removes it.
// - mock_consent: which accounts accepted the notice. It outlives sign-out, so the notice does not
//   return on the next sign-in. It ends when the browser closes, or at /api/mock/reset.

export const SESSION_COOKIE = "mock_session";
export const CONSENT_COOKIE = "mock_consent";

function key(): Buffer {
  const env = getEnv();
  return createHash("sha256")
    .update(`mock-auth:${env.SUPABASE_SECRET_KEY}:${env.MOCK_AUTH_ACCOUNTS}`)
    .digest();
}

function signature(payload: string): string {
  return createHmac("sha256", key()).update(payload).digest("base64url");
}

function readCookie(header: string | null, name: string): unknown {
  const pair = header
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  if (!pair) return undefined;
  const [payload, signed] = pair.slice(name.length + 1).split(".");
  if (!payload || !signed) return undefined;
  const expected = Buffer.from(signature(payload));
  const given = Buffer.from(signed);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return undefined;
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return undefined;
  }
}

/** A Set-Cookie value. Not "Secure": the mock runs on http://localhost only. */
export function setCookie(name: string, value: unknown): string {
  const payload = Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${name}=${payload}.${signature(payload)}; Path=/; HttpOnly; SameSite=Lax`;
}

export function clearCookie(name: string): string {
  return `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

/** The signed-in account, looked up again so a changed account list takes effect. */
export function sessionAccount(cookieHeader: string | null): MockAccount | undefined {
  const email = readCookie(cookieHeader, SESSION_COOKIE);
  return mockAccounts().find((account) => account.email === email);
}

export function consentedEmails(cookieHeader: string | null): string[] {
  const value = readCookie(cookieHeader, CONSENT_COOKIE);
  return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
}
