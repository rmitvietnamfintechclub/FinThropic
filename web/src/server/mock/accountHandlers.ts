import "server-only";
import {
  accountDtoSchema,
  changePasswordRequestDtoSchema,
  updateAccountRequestDtoSchema,
} from "@/contracts/accounts.dto";
import { nameOf, passwordOf, saveName, savePassword } from "./accountStore";
import { memberOnly } from "./chatHandlers";
import type { MockAccount } from "./config";

// TEMPORARY MOCK of the signed-in person's own account. The account always comes from the
// session, never from the request, so nobody can change another person. Nothing here is logged.

const reply = (account: MockAccount) =>
  Response.json(
    accountDtoSchema.parse({ name: nameOf(account), email: account.email, role: account.role }),
    { headers: { "Cache-Control": "no-store" } },
  );

export const mockGetAccount = memberOnly(async (_request, { account }) => reply(account));

export const mockUpdateAccount = memberOnly(async (request, { account }) => {
  // A role or email in the body is dropped by the contract.
  const input = updateAccountRequestDtoSchema.parse(await request.json().catch(() => undefined));
  saveName(account.email, input.name);
  return reply(account);
});

export const mockChangePassword = memberOnly(async (request, { account, requestId }) => {
  const input = changePasswordRequestDtoSchema.parse(await request.json().catch(() => undefined));
  if (input.currentPassword !== passwordOf(account)) {
    return Response.json({ error: "invalid_request", requestId }, { status: 400 });
  }
  savePassword(account.email, input.newPassword);
  return new Response(null, { status: 204 });
});
