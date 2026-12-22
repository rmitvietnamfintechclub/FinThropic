import {
  type UpdateAccountRequestDto,
  updateAccountRequestDtoSchema,
} from "@/contracts/accounts.dto";

/**
 * Reads and checks the body of PATCH /api/account (#364): a name, trimmed, 1 to 80 characters.
 * Unknown fields are dropped, so a role, status, email or id never reaches the service. A bad name,
 * or a body that is not JSON, is a ZodError, which withErrorHandler turns into 400 invalid_request.
 */
export async function readUpdateAccountRequest(request: Request): Promise<UpdateAccountRequestDto> {
  const body: unknown = await request.json().catch(() => undefined);
  return updateAccountRequestDtoSchema.parse(body);
}
