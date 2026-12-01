import { HttpError } from "./http";
import { leaveForSignIn } from "./signInNotice";

/** On 401, opens sign-in with the reason. True when it did, so the caller can stop. */
export function leaveIfSignedOut(error: unknown): boolean {
  if (!(error instanceof HttpError && error.status === 401)) return false;
  leaveForSignIn("sessionEnded");
  return true;
}
