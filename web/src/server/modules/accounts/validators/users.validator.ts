import {
  type CreateUserRequestDto,
  createUserRequestDtoSchema,
  type UserQueryDto,
  userQueryDtoSchema,
} from "@/contracts/accounts.dto";

// Validator: every input is checked here before a service sees it. The rules are the shared contract,
// so the Admin screen and the backend agree on what a valid account is.

/**
 * Reads and checks the body of POST /api/users.
 * A body that is not JSON is treated like an empty one, so both end as 400 invalid_request
 * (a ZodError, which withErrorHandler turns into 400) instead of a 500.
 * Unknown fields are dropped, so a status, an id or a second role never reaches the service.
 */
export async function readCreateUserRequest(request: Request): Promise<CreateUserRequestDto> {
  const body: unknown = await request.json().catch(() => undefined);
  return createUserRequestDtoSchema.parse(body);
}

/**
 * Reads and checks the query of GET /api/users (#246). A bad value (a role or status the contract
 * does not know, a page of 0, a page size over 100) is a ZodError, which withErrorHandler turns into
 * 400 invalid_request. Unknown parameters are dropped.
 */
export function readUserQuery(request: Request): UserQueryDto {
  return userQueryDtoSchema.parse(Object.fromEntries(new URL(request.url).searchParams));
}
