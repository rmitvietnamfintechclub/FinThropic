import { toast } from "@/common/ui/toast/toastStore";
import { TOAST_IDS } from "@/config/toast-ids";
import { HttpError } from "./http";
import { loadPage } from "./loadPage";

/** On 401, opens sign-in with the reason. True when it did, so the caller can stop. */
export function leaveIfSignedOut(error: unknown): boolean {
  if (!(error instanceof HttpError && error.status === 401)) return false;
  toast.show({
    id: TOAST_IDS.signInNotice,
    tone: "info",
    title: "Your session has ended. Sign in again.",
    duration: 0,
  });
  loadPage("/sign-in");
  return true;
}
