"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { toast } from "@/common/ui/toast/toastStore";
import { signInRequestDtoSchema, type SignInResponseDto } from "@/contracts/auth.dto";
import { signIn } from "./signIn.service";
import { useFinished } from "./useFinished.hook";
import { FIELD_MESSAGES, problemFrom } from "./signIn.messages";

// State and event handlers of the sign-in form. No JSX.

/** Where each role lands after signing in (PBI-042 AC1). The server still guards both areas. */
const HOME_BY_ROLE: Record<SignInResponseDto["role"], string> = {
  member: "/chat",
  ebmb: "/chat",
  admin: "/admin",
};

type Field = "email" | "password";

/** How long the "missing or malformed" messages stay on screen. */
export const FIELD_ERROR_MS = 3000;

/** One toast for this form: a new message replaces the last one. */
const TOAST_ID = "sign-in";

export function useSignIn() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordShown, setPasswordShown] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Field, string>>>({});
  const [busy, setBusy] = useState(false);
  // Set during a "too many attempts" wait of a known length.
  const [lockSeconds, setLockSeconds] = useState<number | null>(null);
  const locked = lockSeconds !== null;
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  // A second Enter before the next render must not send a second request.
  const sending = useRef(false);

  // The logo's progress: half for a finished email, the other half for a finished password.
  const emailValid = (value: string) => signInRequestDtoSchema.shape.email.safeParse(value).success;
  const emailField = useFinished(email, emailValid(email));
  const passwordField = useFinished(password, password.length > 0);
  const progress = (emailField.done ? 0.5 : 0) + (passwordField.done ? 0.5 : 0);

  // A message belongs to this form: it does not follow the person to another page.
  useEffect(() => () => toast.dismiss(TOAST_ID), []);

  /**
   * Any edit removes the messages on screen. The exception is a timed lock: its message explains
   * why the button is disabled, so it stays until the wait is over.
   */
  function clearMessages() {
    if (locked) return;
    toast.dismiss(TOAST_ID);
    setFieldErrors({});
  }

  // After "too many attempts" with a known wait, open the form again by itself.
  useEffect(() => {
    if (lockSeconds === null) return;
    const timer = window.setTimeout(() => {
      setLockSeconds(null);
      toast.dismiss(TOAST_ID);
    }, lockSeconds * 1000);
    return () => window.clearTimeout(timer);
  }, [lockSeconds]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending.current || locked) return;

    const parsed = signInRequestDtoSchema.safeParse({ email, password });
    if (!parsed.success) {
      const wrong = new Set(parsed.error.issues.map((issue) => issue.path[0]));
      const errors = {
        email: wrong.has("email") ? FIELD_MESSAGES.email : undefined,
        password: wrong.has("password") ? FIELD_MESSAGES.password : undefined,
      };
      setFieldErrors(errors);
      toast.show({
        id: TOAST_ID,
        tone: "error",
        title: "Check your details",
        lines: Object.values(errors).filter((line): line is string => line !== undefined),
        duration: FIELD_ERROR_MS,
        // However the toast goes, the red field borders go with it.
        onClose: () => setFieldErrors({}),
      });
      (wrong.has("email") ? emailRef : passwordRef).current?.focus();
      return;
    }

    // Sending a complete form (for example with Enter) finishes both fields.
    emailField.finish();
    passwordField.finish();
    sending.current = true;
    setBusy(true);
    toast.dismiss(TOAST_ID);
    setFieldErrors({});
    try {
      const { role } = await signIn(parsed.data);
      // The button stays busy until the next page replaces this one.
      router.replace(HOME_BY_ROLE[role]);
    } catch (error) {
      const next = problemFrom(error);
      // Without a known wait the form stays usable; the server keeps refusing until it is over.
      const wait = next.kind === "locked" ? (next.waitSeconds ?? null) : null;
      setLockSeconds(wait);
      toast.show({
        id: TOAST_ID,
        // A deactivated account is information, not a mistake to correct.
        tone: next.kind === "deactivated" ? "info" : "error",
        title: next.message,
        // A known wait is a real countdown; every other message stays until an edit or a close.
        duration: wait === null ? 0 : wait * 1000,
        dismissible: wait === null,
        pausable: wait === null,
      });
      // The email is always kept. The password is kept only when the service failed.
      if (next.kind !== "down") {
        setPassword("");
        passwordField.reset();
      }
      if (next.kind === "wrong") passwordRef.current?.focus();
      sending.current = false;
      setBusy(false);
    }
  }

  return {
    email,
    password,
    passwordShown,
    fieldErrors,
    busy,
    locked,
    emailRef,
    passwordRef,
    progress,
    finishEmail: emailField.finish,
    finishPassword: passwordField.finish,
    setEmail: (value: string) => {
      setEmail(value);
      if (!emailValid(value)) emailField.reset();
      clearMessages();
    },
    setPassword: (value: string) => {
      setPassword(value);
      if (value.length === 0) passwordField.reset();
      clearMessages();
    },
    togglePassword: () => setPasswordShown((shown) => !shown),
    submit,
  };
}
