import { API_ROUTES } from "@/config/api-routes";
import {
  accountDtoSchema,
  changePasswordResponseDtoSchema,
  type AccountDto,
  type ChangePasswordRequestDto,
  type UpdateAccountRequestDto,
} from "@/contracts/accounts.dto";
import { signOutResponseDtoSchema } from "@/contracts/auth.dto";
import { getJson } from "@/utils/http";

// Service: knows which routes to call and parses what comes back with the shared contracts.

const send = (method: string, body: object): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export function getAccount(): Promise<AccountDto> {
  return getJson(API_ROUTES.account, accountDtoSchema, { cache: "no-store" });
}

export function updateAccount(change: UpdateAccountRequestDto): Promise<AccountDto> {
  return getJson(API_ROUTES.account, accountDtoSchema, send("PATCH", change));
}

export function uploadAvatar(image: string): Promise<AccountDto> {
  return getJson(API_ROUTES.accountAvatar, accountDtoSchema, send("POST", { image }));
}

export function removeAvatar(): Promise<AccountDto> {
  return getJson(API_ROUTES.accountAvatar, accountDtoSchema, { method: "DELETE" });
}

export function changePassword(change: ChangePasswordRequestDto): Promise<null> {
  return getJson(API_ROUTES.accountPassword, changePasswordResponseDtoSchema, send("POST", change));
}

export function signOut(): Promise<null> {
  return getJson(API_ROUTES.signOut, signOutResponseDtoSchema, { method: "POST" });
}
