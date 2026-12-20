import { z } from "zod";
import {
  type CreateUserRequestDto,
  createUserRequestDtoSchema,
  type UserQueryDto,
  updateUserRequestDtoSchema,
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

const userIdSchema = z.uuid();

/**
 * The :id of /api/users/:id and of the paths under it. A segment that is not a uuid (or not valid
 * percent-encoding) is a ZodError, so 400 invalid_request, before the service is called.
 */
function userIdFromPath(request: Request): string {
  const raw = new URL(request.url).pathname.split("/")[3] ?? "";
  let decoded: unknown;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = undefined;
  }
  return userIdSchema.parse(decoded);
}

/**
 * The part of the PATCH contract that is built. The contract takes a role or a status, one at a time,
 * because that is what the Admin screen sends. #106 builds deactivation only: {status: "active"} comes
 * with #237, and a role change has no issue yet, so both are 400 until then.
 */
const deactivateOnlySchema = updateUserRequestDtoSchema.pipe(
  z.object({ status: z.literal("deactivated") }),
);

/**
 * Reads and checks PATCH /api/users/:id: the id from the path, and a body that asks to deactivate.
 * A path segment that is not a uuid (or not valid percent-encoding), a body that is not JSON, and any
 * other body all end as a ZodError, so 400 invalid_request, before the service is called.
 * Returns only the id: the body has nothing else to say until #237.
 */
export async function readDeactivateUserRequest(request: Request): Promise<string> {
  const userId = userIdFromPath(request);
  const body: unknown = await request.json().catch(() => undefined);
  deactivateOnlySchema.parse(body);
  return userId;
}

/**
 * Reads POST /api/users/:id/invitation (#236): only the id from the path. The request has no body,
 * and any body sent is ignored.
 */
export function readResendInvitationRequest(request: Request): string {
  return userIdFromPath(request);
}
