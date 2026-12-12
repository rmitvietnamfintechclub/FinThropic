"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { toast } from "@/common/ui/toast/toastStore";
import { forgotPasswordRequestDtoSchema } from "@/contracts/auth.dto";
import { FIELD_MESSAGES, forgotProblemFrom } from "../passwordReset.messages";
import { requestResetLink } from "../services/passwordReset.service";

// State and event handlers of the forgot password form (#238). No JSX.

/** One toast for this form: a new message replaces the last one. */
const TOAST_ID = "forgot-password";

export function useForgotPassword() {
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  /** The address the link was asked for. Set, the form gives way to "check your email". */
  const [sentTo, setSentTo] = useState<string | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  // A second Enter before the next render must not send a second request.
  const sending = useRef(false);

  // This form's message goes when the person leaves the page.
  useEffect(() => () => toast.dismiss(TOAST_ID), []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending.current) return;

    const parsed = forgotPasswordRequestDtoSchema.safeParse({ email });
    if (!parsed.success) {
      setEmailError(FIELD_MESSAGES.email);
      toast.show({ id: TOAST_ID, tone: "error", title: FIELD_MESSAGES.email, duration: 3000 });
      emailRef.current?.focus();
      return;
    }

    sending.current = true;
    setBusy(true);
    toast.dismiss(TOAST_ID);
    try {
      await requestResetLink(parsed.data);
      // The same screen for every address: the server never says whether it has an account.
      setSentTo(parsed.data.email);
    } catch (error) {
      toast.show({
        id: TOAST_ID,
        tone: "error",
        title: forgotProblemFrom(error).message,
        duration: 0,
      });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return {
    email,
    emailError,
    busy,
    sentTo,
    emailRef,
    setEmail: (value: string) => {
      setEmail(value);
      setEmailError(undefined);
      toast.dismiss(TOAST_ID);
    },
    /** Back to the form, to ask again or for another address. */
    askAgain: () => setSentTo(null),
    submit,
  };
}
