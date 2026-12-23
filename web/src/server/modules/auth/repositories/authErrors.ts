import "server-only";

interface AuthFailure {
  status?: number;
  code?: string;
  message: string;
}

/** Auth said no: a 4xx other than 429. 429 is Auth throttling us. */
export function isAuthRefusal(error: AuthFailure): boolean {
  const status = error.status ?? 0;
  return status >= 400 && status < 500 && status !== 429;
}

/**
 * Auth's answers when it will not take a new password: `weak_password` (under its minimum length or
 * requirements, or a leaked password on plans that check) and `validation_failed` (over 72 bytes).
 */
const PASSWORD_REFUSALS = new Set(["weak_password", "validation_failed"]);

export const isPasswordRefusal = (error: AuthFailure): boolean =>
  error.code !== undefined && PASSWORD_REFUSALS.has(error.code);

export function authErrorText(error: AuthFailure): string {
  return `${error.status ?? "no status"} ${error.code ?? error.message}`;
}
