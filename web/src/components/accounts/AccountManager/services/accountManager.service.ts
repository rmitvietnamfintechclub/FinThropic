import { API_ROUTES } from "@/config/api-routes";
import {
  accountDtoSchema,
  invitationResponseDtoSchema,
  userDtoSchema,
  userListDtoSchema,
  type AccountDto,
  type CreateUserRequestDto,
  type UserDto,
  type UserListDto,
  type UserRoleDto,
} from "@/contracts/accounts.dto";
import { getJson, queryString } from "@/utils/http";

// Service: knows which routes to call and parses what comes back with the shared contracts.

export interface UserFilters {
  search: string;
  role: UserRoleDto | "";
  status: UserDto["status"] | "";
  page: number;
}

const one = (id: string) => `${API_ROUTES.users}/${encodeURIComponent(id)}`;
const send = (method: string, body: object): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export function listUsers(filters: UserFilters): Promise<UserListDto> {
  return getJson(`${API_ROUTES.users}${queryString({ ...filters })}`, userListDtoSchema, {
    cache: "no-store",
  });
}

/** The signed-in Admin, whose own role and status cannot be changed. */
export function getOwnAccount(): Promise<AccountDto> {
  return getJson(API_ROUTES.account, accountDtoSchema);
}

export function createUser(user: CreateUserRequestDto): Promise<UserDto> {
  return getJson(API_ROUTES.users, userDtoSchema, send("POST", user));
}

export function updateUser(
  id: string,
  change: { role: UserRoleDto } | { status: UserDto["status"] },
): Promise<UserDto> {
  return getJson(one(id), userDtoSchema, send("PATCH", change));
}

export function resendInvitation(id: string): Promise<null> {
  return getJson(`${one(id)}/invitation`, invitationResponseDtoSchema, { method: "POST" });
}
