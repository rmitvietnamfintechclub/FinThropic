import type { z } from "zod";
import {
  type UserDto,
  type UserListDto,
  userDtoSchema,
  userListDtoSchema,
} from "@/contracts/accounts.dto";
import type { Account, AccountPage } from "../interfaces/accounts.interface";

// DTO: what leaves the module. Fields are copied by name, so nothing else on the row can leak out, and
// the result is checked against the shared contract: a role or status the contract does not know is
// a 500, never a response the Admin screen cannot read.

/**
 * The value, checked against a contract schema. safeParse, not parse: a ZodError would reach
 * withErrorHandler as 400 invalid_request, blaming the caller for our own data. A plain Error is a
 * logged 500. The message names the fields only, never their values (names and emails).
 */
export function checked<S extends z.ZodType>(schema: S, value: unknown, what: string): z.infer<S> {
  const result = schema.safeParse(value);
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join(".")).join(", ");
    throw new Error(`${what} breaks the contract at: ${fields}`);
  }
  return result.data;
}

/** The account's fields, by name, with Postgres times as ISO 8601 in UTC. Not checked yet. */
function fieldsOf(account: Account) {
  return {
    id: account.id,
    name: account.name,
    email: account.email,
    role: account.role,
    status: account.status,
    semester: account.semester,
    // Postgres answers "2026-12-02 03:04:05.123456+00"; the contract wants ISO 8601 in UTC.
    lastSignInAt: account.lastSignInAt ? new Date(account.lastSignInAt).toISOString() : null,
    createdAt: new Date(account.createdAt).toISOString(),
  };
}

export function toUserDto(account: Account): UserDto {
  return checked(userDtoSchema, fieldsOf(account), "account");
}

/** GET /api/users (#246): one page, checked as a whole, so one bad row is a 500 for the page. */
export function toUserListDto(page: AccountPage): UserListDto {
  return checked(
    userListDtoSchema,
    {
      items: page.accounts.map(fieldsOf),
      page: page.page,
      pageSize: page.pageSize,
      total: page.total,
    },
    "account list",
  );
}
