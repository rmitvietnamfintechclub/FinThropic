import { NEW_PASSWORD_MAX_BYTES, NEW_PASSWORD_MIN_LENGTH } from "@/contracts/accounts.dto";
import { HttpError } from "@/utils/http";

// The words on the forgot password and set password screens. The server sends status codes; the
// screen chooses the words (docs/ENDPOINTS.md).

export const FIELD_MESSAGES = {
  email: "Enter an email like name@rmit.edu.vn.",
  passwordLength: `Use at least ${NEW_PASSWORD_MIN_LENGTH} characters.`,
  // The limit is in bytes, which a person cannot count, so say what it means.
  passwordTooLong: `Use a shorter password. The limit is ${NEW_PASSWORD_MAX_BYTES} characters without marks; a letter with a mark counts as 2 or 3.`,
  passwordsDiffer: "The two passwords are not the same.",
};

/** The rule under the new password field. */
export const PASSWORD_HINT = `At least ${NEW_PASSWORD_MIN_LENGTH} characters. A few words you will remember make a good one.`;

export type ProblemKind = "locked" | "link" | "refused" | "down";

export interface ResetProblem {
  kind: ProblemKind;
  message: string;
}

function waitMessage(start: string, seconds: number | undefined): string {
  if (seconds === undefined) return `${start} Try again in a few minutes.`;
  const minutes = Math.ceil(seconds / 60);
  return `${start} Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`;
}

/** Asking for a link. Any answer but 429 or a failure is the same "check your email". */
export function forgotProblemFrom(error: unknown): ResetProblem {
  if (error instanceof HttpError && error.status === 429) {
    return { kind: "locked", message: waitMessage("Too many requests.", error.retryAfterSeconds) };
  }
  return {
    kind: "down",
    message: "Password reset isn't available right now. Try again in a minute.",
  };
}

/**
 * Setting the password. 401 is a link the server refused (expired, used, or never sent). 400 is a
 * password Supabase Auth refused after the link was used: the screen checks the password and the
 * link with the same contract before sending, so the request itself is never what is wrong.
 */
export function setProblemFrom(error: unknown): ResetProblem {
  const status = error instanceof HttpError ? error.status : undefined;
  if (status === 401) {
    return { kind: "link", message: "This link has expired or was already used." };
  }
  if (status === 400) {
    return { kind: "refused", message: "This password was refused." };
  }
  if (status === 429) {
    return {
      kind: "locked",
      message: waitMessage("Too many attempts.", (error as HttpError).retryAfterSeconds),
    };
  }
  return {
    kind: "down",
    message: "Setting a password isn't available right now. Try again in a minute.",
  };
}
