import { type AccountDto, accountDtoSchema } from "@/contracts/accounts.dto";
import type { StoredOwnAccount } from "../interfaces/accounts.interface";
import { checked } from "./users.dto";

// DTO: what GET and PATCH /api/account send, checked against the contract the settings dialog parses.
export function toAccountDto(account: StoredOwnAccount, role: AccountDto["role"]): AccountDto {
  return checked(
    accountDtoSchema,
    // No picture is stored yet (#365), so the screen shows the initials.
    { name: account.name, email: account.email, role, avatarUrl: null },
    "own account",
  );
}
