"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "@/common/ui/toast/toastStore";
import { TOAST_IDS } from "@/config/toast-ids";
import { HttpError } from "@/utils/http";
import { loadPage } from "@/utils/loadPage";
import { acceptNotice, signOut } from "../services/consentNotice.service";

// State and event handlers of the privacy notice. No JSX.

/** Where accepting leads: an Admin to the admin area, everyone else to the chat. */
const afterAccept = (role: string) => (role === "admin" ? "/admin" : "/chat");

const SIGN_IN = "/sign-in";
const TOAST_ID = "consent";

export const DECLINED_MESSAGE = "You need to accept the privacy notice to use FinThropic.";
export const SIGN_OUT_UNCONFIRMED =
  "We could not confirm that you are signed out. On a shared computer, close the browser.";

export type Choice = "accept" | "decline";

export function useConsentNotice() {
  const router = useRouter();
  const [pending, setPending] = useState<Choice | null>(null);
  // A second press before the next render must not send a second request.
  const sending = useRef(false);

  // Next.js keeps a page you leave. Reset on leaving, so it never comes back stuck on "Saving".
  useEffect(
    () => () => {
      sending.current = false;
      setPending(null);
      toast.dismiss(TOAST_ID);
    },
    [],
  );

  /** A message that is waiting on the sign-in page. It stays until closed or a field changes. */
  function sendToSignIn(title: string, lines?: string[]) {
    toast.show({ id: TOAST_IDS.signInNotice, tone: "info", title, lines, duration: 0 });
    router.replace(SIGN_IN);
  }

  function start(choice: Choice): boolean {
    if (sending.current) return false;
    sending.current = true;
    setPending(choice);
    toast.dismiss(TOAST_ID);
    return true;
  }

  async function accept() {
    if (!start("accept")) return;
    try {
      const { role } = await acceptNotice();
      // A fresh load, so the server sees the saved acceptance. The buttons stay busy until then.
      loadPage(afterAccept(role));
    } catch (error) {
      if (error instanceof HttpError && error.status === 401) {
        sendToSignIn("Your session has ended. Sign in again.");
        return;
      }
      sending.current = false;
      setPending(null);
      // Not accepted, so the person stays here and can try again.
      toast.show({
        id: TOAST_ID,
        tone: "error",
        title: "We could not save your choice. Try again in a minute.",
        duration: 0,
      });
    }
  }

  async function decline() {
    if (!start("decline")) return;
    let signedOut = true;
    try {
      await signOut();
    } catch (error) {
      // 401 means there is no session left, which is what we wanted.
      signedOut = error instanceof HttpError && error.status === 401;
    }
    // Declining always leaves the notice: nothing is accepted, so the server keeps the app closed.
    // If signing out failed, say so instead of pretending it worked.
    sendToSignIn(DECLINED_MESSAGE, signedOut ? undefined : [SIGN_OUT_UNCONFIRMED]);
  }

  return { pending, accept, decline };
}
