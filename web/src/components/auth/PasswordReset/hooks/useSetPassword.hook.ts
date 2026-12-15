"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { toast } from "@/common/ui/toast/toastStore";
import {
  countPasswordCharacters,
  newPasswordSchema,
  NEW_PASSWORD_MIN_LENGTH,
} from "@/contracts/accounts.dto";
import { setPasswordRequestDtoSchema, type SetPasswordRequestDto } from "@/contracts/auth.dto";
import { FIELD_MESSAGES, setProblemFrom } from "../passwordReset.messages";
import { setPassword } from "../services/passwordReset.service";

// State and event handlers of the set password form (#238). No JSX.

/** One toast for this form: a new message replaces the last one. */
const TOAST_ID = "set-password";

type Link = Pick<SetPasswordRequestDto, "tokenHash" | "type">;
type Field = "password" | "again";

/** The link's token and type, or null when the address does not hold a usable link. */
function readLink(tokenHash: string | undefined, type: string | undefined): Link | null {
  const shape = setPasswordRequestDtoSchema.shape;
  const hash = shape.tokenHash.safeParse(tokenHash);
  const kind = shape.type.safeParse(type);
  return hash.success && kind.success ? { tokenHash: hash.data, type: kind.data } : null;
}

/**
 * `form`: choosing a password. `link`: the link cannot be used (missing, malformed, expired or used).
 * `refused`: Supabase Auth would not take the password, and the link is used up.
 * `done`: the password is set and every session has ended.
 */
export type SetPasswordStage = "form" | "link" | "refused" | "done";

export function useSetPassword({ tokenHash, type }: { tokenHash?: string; type?: string }) {
  const [link] = useState(() => readLink(tokenHash, type));
  const [stage, setStage] = useState<SetPasswordStage>(link ? "form" : "link");
  const [password, setPasswordValue] = useState("");
  const [again, setAgain] = useState("");
  const [shown, setShown] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Field, string>>>({});
  const [busy, setBusy] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const againRef = useRef<HTMLInputElement>(null);
  // A second Enter before the next render must not send a second request.
  const sending = useRef(false);

  // This form's message goes when the person leaves the page.
  useEffect(() => () => toast.dismiss(TOAST_ID), []);

  function clearMessages() {
    setFieldErrors({});
    toast.dismiss(TOAST_ID);
  }

  /** The field messages for the two passwords, checked with the same rule as the server. */
  function check(): Partial<Record<Field, string>> {
    if (!newPasswordSchema.safeParse(password).success) {
      return {
        password:
          countPasswordCharacters(password) < NEW_PASSWORD_MIN_LENGTH
            ? FIELD_MESSAGES.passwordLength
            : FIELD_MESSAGES.passwordTooLong,
      };
    }
    return password === again ? {} : { again: FIELD_MESSAGES.passwordsDiffer };
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending.current || !link) return;

    const errors = check();
    if (errors.password || errors.again) {
      setFieldErrors(errors);
      toast.show({
        id: TOAST_ID,
        tone: "error",
        title: errors.password ?? errors.again ?? "",
        duration: 3000,
      });
      (errors.password ? passwordRef : againRef).current?.focus();
      return;
    }

    sending.current = true;
    setBusy(true);
    clearMessages();
    try {
      await setPassword({ ...link, password });
      // The password is not kept on screen once it has done its job.
      setPasswordValue("");
      setAgain("");
      setStage("done");
    } catch (error) {
      const problem = setProblemFrom(error);
      if (problem.kind === "link" || problem.kind === "refused") {
        setPasswordValue("");
        setAgain("");
        setStage(problem.kind);
      } else {
        toast.show({ id: TOAST_ID, tone: "error", title: problem.message, duration: 0 });
      }
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return {
    stage,
    /** Null when the address holds no usable link. */
    type: link?.type ?? null,
    password,
    again,
    shown,
    fieldErrors,
    busy,
    passwordRef,
    againRef,
    setPassword: (value: string) => {
      setPasswordValue(value);
      clearMessages();
    },
    setAgain: (value: string) => {
      setAgain(value);
      clearMessages();
    },
    toggleShown: () => setShown((value) => !value),
    submit,
  };
}
