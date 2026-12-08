import { type UserDto, userDtoSchema } from "@/contracts/accounts.dto";
import type { Account } from "../interfaces/accounts.interface";

// DTO: what leaves the module. Fields are copied by name, so nothing else on the row can leak out, and
// the result is checked against the shared contract: a role or status the contract does not know is
// a 500, never a response the Admin screen cannot read.
export function toUserDto(account: Account): UserDto {
  return userDtoSchema.parse({
    id: account.id,
    name: account.name,
    email: account.email,
    role: account.role,
    status: account.status,
    semester: account.semester,
    // Postgres answers "2026-12-02 03:04:05.123456+00"; the contract wants ISO 8601 in UTC.
    lastSignInAt: account.lastSignInAt ? new Date(account.lastSignInAt).toISOString() : null,
    createdAt: new Date(account.createdAt).toISOString(),
  });
}
