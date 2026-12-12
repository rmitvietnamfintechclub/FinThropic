import { API_ROUTES } from "@/config/api-routes";
import {
  forgotPasswordResponseDtoSchema,
  type ForgotPasswordRequestDto,
  setPasswordResponseDtoSchema,
  type SetPasswordRequestDto,
} from "@/contracts/auth.dto";
import { getJson } from "@/utils/http";

// Service: knows which route to call and parses what comes back with the shared contract.

export async function requestResetLink(request: ForgotPasswordRequestDto): Promise<void> {
  await getJson(API_ROUTES.forgotPassword, forgotPasswordResponseDtoSchema, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
}

export async function setPassword(request: SetPasswordRequestDto): Promise<void> {
  await getJson(API_ROUTES.setPassword, setPasswordResponseDtoSchema, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
}
