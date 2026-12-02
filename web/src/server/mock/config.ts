import "server-only";
import { z } from "zod";
import { roleDtoSchema } from "@/contracts/roles";
import { getEnv } from "@/server/config/env";

// TEMPORARY MOCK SIGN-IN, for testing the screens on a developer's machine. Delete this folder,
// web/src/proxy.ts and the routes that import it when the real auth (#107) and consent (#108)
// land. It is not security: no password hashing, no rate limit, no database.

const accountsSchema = z.array(
  z.object({
    email: z.string().trim().toLowerCase().pipe(z.email()),
    password: z.string().min(1),
    role: roleDtoSchema,
  }),
);

export type MockAccount = z.infer<typeof accountsSchema>[number];

/** On only when asked for, and never in a production build (Vercel included). */
export function mockEnabled(): boolean {
  const env = getEnv();
  return env.MOCK_AUTH_ENABLED && env.NODE_ENV !== "production";
}

/** Whether the made-up chat answers, in place of the real route. */
export function mockChatEnabled(): boolean {
  return mockEnabled() && getEnv().MOCK_CHAT_ENABLED !== false;
}

export function mockAccounts(): MockAccount[] {
  const raw = getEnv().MOCK_AUTH_ACCOUNTS;
  let json: unknown;
  try {
    json = JSON.parse(raw || "[]");
  } catch {
    json = undefined;
  }
  const parsed = accountsSchema.safeParse(json);
  // Name the variable only: its value holds passwords.
  if (!parsed.success) throw new Error("MOCK_AUTH_ACCOUNTS is not a valid list of accounts");
  return parsed.data;
}
