import { HttpError } from "@/utils/http";

// The words on the screen, from the team's sign-in wireframe. The server sends status codes; the
// screen chooses the words (docs/ENDPOINTS.md).

export const FIELD_MESSAGES = {
  email: "Enter an email like name@rmit.edu.vn.",
  password: "Enter your password.",
};

export type ProblemKind = "wrong" | "locked" | "deactivated" | "down";

export interface SignInProblem {
  kind: ProblemKind;
  message: string;
  /** Set when the form must wait before another attempt. */
  waitSeconds?: number;
}

function lockedMessage(seconds: number | undefined): string {
  if (seconds === undefined) return "Too many attempts. Try again in a few minutes.";
  const minutes = Math.ceil(seconds / 60);
  return `Too many attempts. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`;
}

/**
 * Turns a failed request into what the person is told. A wrong password and an unknown email get
 * exactly the same words (PBI-042 AC2). "Deactivated" is shown only for a 403, which the server
 * must send only when the password was right, so it never reveals which emails exist.
 */
export function problemFrom(error: unknown): SignInProblem {
  const status = error instanceof HttpError ? error.status : undefined;
  if (status === 400 || status === 401) {
    return { kind: "wrong", message: "Email or password is wrong." };
  }
  if (status === 403) {
    return {
      kind: "deactivated",
      message:
        "This account is no longer active. If you think this is a mistake, contact a club admin.",
    };
  }
  if (status === 429) {
    const seconds = (error as HttpError).retryAfterSeconds;
    return { kind: "locked", message: lockedMessage(seconds), waitSeconds: seconds };
  }
  return {
    kind: "down",
    message: "Sign-in isn't available right now. Try again in a minute.",
  };
}
