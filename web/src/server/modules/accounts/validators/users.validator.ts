import { z } from "zod";
import {
  type CreateUserRequestDto,
  createUserRequestDtoSchema,
  rosterRequestDtoSchema,
  type UserQueryDto,
  updateUserRequestDtoSchema,
  userQueryDtoSchema,
  userRoleDtoSchema,
  userStatusDtoSchema,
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
 * The PATCH contract as one change: a status (deactivate #106, reactivate #237) or a role (#496). The
 * contract already refuses both at once, or neither; this only tells TypeScript which one it is.
 */
const changeSchema = updateUserRequestDtoSchema.pipe(
  z.union([z.object({ status: userStatusDtoSchema }), z.object({ role: userRoleDtoSchema })]),
);

/**
 * Reads and checks PATCH /api/users/:id: the id from the path, and the one change. A path segment that
 * is not a uuid (or not valid percent-encoding), a body that is not JSON, and any other body all end as
 * a ZodError, so 400 invalid_request, before the service is called.
 */
export async function readUpdateUserRequest(
  request: Request,
): Promise<{ userId: string; change: z.infer<typeof changeSchema> }> {
  const userId = userIdFromPath(request);
  const body: unknown = await request.json().catch(() => undefined);
  return { userId, change: changeSchema.parse(body) };
}

/**
 * Reads POST /api/users/:id/invitation (#236): only the id from the path. The request has no body,
 * and any body sent is ignored.
 */
export function readResendInvitationRequest(request: Request): string {
  return userIdFromPath(request);
}

/** Reads the body of both roster routes (#497): the text of the CSV file. */
export async function readRosterRequest(request: Request): Promise<string> {
  const body: unknown = await request.json().catch(() => undefined);
  return rosterRequestDtoSchema.parse(body).csv;
}
