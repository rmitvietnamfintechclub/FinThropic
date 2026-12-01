import { API_ROUTES } from "@/config/api-routes";
import {
  signInResponseDtoSchema,
  type SignInRequestDto,
  type SignInResponseDto,
} from "@/contracts/auth.dto";
import { getJson } from "@/utils/http";

// Service: knows which route to call and parses what comes back with the shared contract.
export function signIn(request: SignInRequestDto): Promise<SignInResponseDto> {
  return getJson(API_ROUTES.signIn, signInResponseDtoSchema, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
}
