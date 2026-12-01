import "server-only";
import {
  accountDtoSchema,
  avatarRequestDtoSchema,
  changePasswordRequestDtoSchema,
  updateAccountRequestDtoSchema,
} from "@/contracts/accounts.dto";
import { avatarOf, nameOf, passwordOf, saveAvatar, saveName, savePassword } from "./accountStore";
import { memberOnly } from "./chatHandlers";
import type { MockAccount } from "./config";

// TEMPORARY MOCK of the signed-in person's own account. The account always comes from the
// session, never from the request, so nobody can change another person. Nothing here is logged.

const reply = (account: MockAccount) =>
  Response.json(
    accountDtoSchema.parse({
      name: nameOf(account),
      email: account.email,
      role: account.role,
      avatarUrl: avatarOf(account),
    }),
    { headers: { "Cache-Control": "no-store" } },
  );

export const mockGetAccount = memberOnly(async (_request, { account }) => reply(account));

export const mockUpdateAccount = memberOnly(async (request, { account }) => {
  // A role or email in the body is dropped by the contract.
  const input = updateAccountRequestDtoSchema.parse(await request.json().catch(() => undefined));
  saveName(account.email, input.name);
  return reply(account);
});

/** The bytes must really be the kind of picture the data URL says, not only be named so. */
function isImage(dataUrl: string): boolean {
  const [head, data] = dataUrl.split(",");
  const bytes = Buffer.from(data ?? "", "base64");
  const starts = (...values: number[]) => values.every((value, i) => bytes[i] === value);
  if (head.includes("image/jpeg")) return starts(0xff, 0xd8, 0xff);
  if (head.includes("image/png")) return starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  return bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
}

export const mockSaveAvatar = memberOnly(async (request, { account, requestId }) => {
  const input = avatarRequestDtoSchema.parse(await request.json().catch(() => undefined));
  if (!isImage(input.image)) {
    return Response.json({ error: "invalid_request", requestId }, { status: 400 });
  }
  saveAvatar(account.email, input.image);
  return reply(account);
});

export const mockRemoveAvatar = memberOnly(async (_request, { account }) => {
  saveAvatar(account.email, null);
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
