import { type ConsentResponseDto, consentResponseDtoSchema } from "@/contracts/accounts.dto";

// DTO: what POST /api/consent sends. Checked against the shared contract, which the notice screen
// parses too.
export function toConsentResponseDto(
  consentAt: string,
  role: ConsentResponseDto["role"],
): ConsentResponseDto {
  const checked = consentResponseDtoSchema.safeParse({
    // Postgres answers "2026-12-09 06:50:35.123+00"; the contract wants ISO 8601 in UTC.
    consentAt: new Date(consentAt).toISOString(),
    role,
  });
  // safeParse, not parse: a ZodError would reach withErrorHandler as a 400 invalid_request, blaming
  // the caller for our own data. A plain Error is a logged 500. Field names only: no values.
  if (!checked.success) {
    const fields = checked.error.issues.map((issue) => issue.path.join(".")).join(", ");
    throw new Error(`consent response breaks the contract at: ${fields}`);
  }
  return checked.data;
}
