import { API_ROUTES } from "@/config/api-routes";
import { consentResponseDtoSchema, type ConsentResponseDto } from "@/contracts/accounts.dto";
import { signOutResponseDtoSchema } from "@/contracts/auth.dto";
import { getJson } from "@/utils/http";

// Service: knows which routes to call and parses what comes back with the shared contracts.

/** Saves that the signed-in person accepted the notice. */
export function acceptNotice(): Promise<ConsentResponseDto> {
  return getJson(API_ROUTES.consent, consentResponseDtoSchema, { method: "POST" });
}

/** Ends the session of a person who declined. */
export function signOut(): Promise<null> {
  return getJson(API_ROUTES.signOut, signOutResponseDtoSchema, { method: "POST" });
}
