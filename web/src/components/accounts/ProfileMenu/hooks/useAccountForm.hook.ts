"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "@/common/ui/toast/toastStore";
import { TOAST_IDS } from "@/config/toast-ids";
import {
  NEW_PASSWORD_MIN_LENGTH,
  changePasswordRequestDtoSchema,
  updateAccountRequestDtoSchema,
  type AccountDto,
} from "@/contracts/accounts.dto";
import { HttpError } from "@/utils/http";
import { loadPage } from "@/utils/loadPage";
import { useProfileStore } from "../profile.store";
import { changePassword, updateAccount } from "../services/profileMenu.service";

// State and event handlers of the Account tab. No JSX. What was typed lives only here, so closing
// the dialog forgets it.

const TOAST_ID = "settings";
const NO_PASSWORDS = { current: "", next: "", again: "" };

export type PasswordField = keyof typeof NO_PASSWORDS;

const say = (tone: "success" | "error", title: string) =>
  toast.show({ id: TOAST_ID, tone, title, duration: tone === "success" ? 4000 : 6000 });

/** True when the session ended, and the person was sent to sign in again. */
function sessionEnded(error: unknown): boolean {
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

export function useAccountForm(account: AccountDto) {
  const setAccount = useProfileStore((state) => state.setAccount);
  const [name, setName] = useState(account.name);
  const [passwords, setPasswords] = useState(NO_PASSWORDS);
  const [invalid, setInvalid] = useState<"name" | PasswordField | null>(null);
  const [saving, setSaving] = useState<"name" | "password" | null>(null);
  const sending = useRef(false);

  useEffect(
    () => () => {
      toast.dismiss(TOAST_ID);
    },
    [],
  );

  function refuse(field: "name" | PasswordField, message: string) {
    setInvalid(field);
    say("error", message);
  }

  async function saveName(event: FormEvent) {
    event.preventDefault();
    if (sending.current) return;
    const input = updateAccountRequestDtoSchema.safeParse({ name });
    if (!input.success) return refuse("name", "Enter a name of up to 80 characters.");
    sending.current = true;
    setSaving("name");
    try {
      const saved = await updateAccount(input.data);
      setAccount(saved);
      setName(saved.name);
      say("success", "Name saved.");
    } catch (error) {
      if (!sessionEnded(error)) say("error", "We could not save your name. Try again.");
    } finally {
      sending.current = false;
      setSaving(null);
    }
  }

  async function savePassword(event: FormEvent) {
    event.preventDefault();
    if (sending.current) return;
    if (!passwords.current) return refuse("current", "Enter your current password.");
    if (passwords.next.length < NEW_PASSWORD_MIN_LENGTH) {
      return refuse("next", `Use at least ${NEW_PASSWORD_MIN_LENGTH} characters.`);
    }
    if (passwords.next !== passwords.again) {
      return refuse("again", "The two new passwords are not the same.");
    }
    const input = changePasswordRequestDtoSchema.safeParse({
      currentPassword: passwords.current,
      newPassword: passwords.next,
    });
    if (!input.success) {
      return refuse("next", "Choose a new password that differs from the current one.");
    }
    sending.current = true;
    setSaving("password");
    try {
      await changePassword(input.data);
      setPasswords(NO_PASSWORDS);
      say("success", "Password changed.");
    } catch (error) {
      if (sessionEnded(error)) return;
      if (error instanceof HttpError && error.status === 400) {
        refuse("current", "Check your current password and try again.");
      } else {
        say("error", "We could not change your password. Try again.");
      }
    } finally {
      sending.current = false;
      setSaving(null);
    }
  }

  return {
    name,
    nameChanged: name.trim() !== account.name,
    setName: (value: string) => {
      setName(value);
      setInvalid(null);
    },
    passwords,
    setPassword: (field: PasswordField, value: string) => {
      setPasswords((all) => ({ ...all, [field]: value }));
      setInvalid(null);
    },
    invalid,
    saving,
    saveName,
    savePassword,
  };
}
