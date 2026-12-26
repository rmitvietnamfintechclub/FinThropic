import { type AccountDto, accountDtoSchema } from "@/contracts/accounts.dto";
import type { OwnAccount } from "../interfaces/accounts.interface";
import { checked } from "./users.dto";

// DTO: what GET and PATCH /api/account and the avatar routes send, checked against the contract the settings dialog parses.
export function toAccountDto(account: OwnAccount, role: AccountDto["role"]): AccountDto {
  return checked(
    accountDtoSchema,
    { name: account.name, email: account.email, role, avatarUrl: account.avatarUrl },
    "own account",
  );
}
