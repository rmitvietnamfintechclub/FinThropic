"use client";

import { Eye, EyeOff, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { BUTTON_BASE, NAVY_SPECULAR, PLAIN_SPECULAR } from "@/common/ui/brand/buttonStyle";
import SpecularButton from "@/common/ui/SpecularButton";
import { useForgotPassword } from "./hooks/useForgotPassword.hook";
import { useSetPassword } from "./hooks/useSetPassword.hook";
import { PASSWORD_HINT } from "./passwordReset.messages";
import { Field } from "./sub-components/Field";
import { ResetCard, TITLES } from "./sub-components/ResetCard";

const SIZE = { ...BUTTON_BASE, width: "100%" };
const LINK =
  "font-medium underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ink";

const Spinner = () => <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" />;

// Package entry: view only. Forgot password and set password (PBI-042.4, #238). Design:
// docs/design/DESIGN.md. The set password page serves the reset link and the invitation link.

/** /forgot-password: asks for a reset link. Every address gets the same "check your email". */
export function ForgotPassword() {
  const form = useForgotPassword();

  if (form.sentTo !== null) {
    return (
      <ResetCard heading={TITLES.checkEmail}>
        <p>
          If <strong className="break-all">{form.sentTo}</strong> has an account, a link to set a
          new password is on its way. It works once, for one hour.
        </p>
        <p className="text-sm text-ink-muted">
          Nothing after a few minutes? Check your spam folder, or{" "}
          <button type="button" onClick={form.askAgain} className={LINK}>
            ask again
          </button>
          .
        </p>
        <SpecularButton {...PLAIN_SPECULAR} style={SIZE} href="/sign-in">
          Back to sign in
        </SpecularButton>
      </ResetCard>
    );
  }

  return (
    <ResetCard heading={TITLES.forgot}>
      <p>Enter the email of your account. We will send you a link to set a new password.</p>
      <form noValidate onSubmit={form.submit} className="flex flex-col gap-5">
        <Field
          id="forgot-email"
          label="Email"
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="name@rmit.edu.vn"
          value={form.email}
          readOnly={form.busy}
          onChange={(event) => form.setEmail(event.target.value)}
          error={form.emailError}
          inputRef={form.emailRef}
        />
        <SpecularButton {...NAVY_SPECULAR} style={SIZE} type="submit" disabled={form.busy}>
          {form.busy ? (
            <>
              <Spinner />
              Sending…
            </>
          ) : (
            "Send the link"
          )}
        </SpecularButton>
        <p role="status" className="sr-only">
          {form.busy ? "Sending the link…" : ""}
        </p>
      </form>
      <p className="border-t pt-4 text-sm text-ink-muted">
        Remembered it?{" "}
        <Link href="/sign-in" className={LINK}>
          Sign in
        </Link>
      </p>
    </ResetCard>
  );
}

/**
 * /set-password, opened from a reset email or an invitation. `tokenHash` and `type` come from the
 * link; the page passes them as they are and this checks them.
 */
export function SetPassword({ tokenHash, type }: { tokenHash?: string; type?: string }) {
  const form = useSetPassword({ tokenHash, type });
  const ShowIcon = form.shown ? EyeOff : Eye;

  if (form.stage === "done") {
    return (
      <ResetCard heading={TITLES.done}>
        <p>Your password is set. Sign in with it now.</p>
        <p className="text-sm text-ink-muted">
          Any other device signed in to your account is now signed out.
        </p>
        <SpecularButton {...NAVY_SPECULAR} style={SIZE} href="/sign-in">
          Sign in
        </SpecularButton>
      </ResetCard>
    );
  }

  if (form.stage === "link" || form.stage === "refused") {
    return (
      <ResetCard heading={form.stage === "refused" ? TITLES.refused : TITLES.link}>
        {form.stage === "refused" ? (
          <p>This password was refused, and the link has now been used. Choose another password.</p>
        ) : (
          <p>This link has expired or was already used. A link works once, for one hour.</p>
        )}
        {form.type === "invite" ? (
          <p className="text-sm text-ink-muted">Ask a club admin to send you a new invitation.</p>
        ) : (
          <p className="text-sm text-ink-muted">Ask for a new link and use the latest email.</p>
        )}
        {form.type !== "invite" && (
          <SpecularButton {...NAVY_SPECULAR} style={SIZE} href="/forgot-password">
            Ask for a new link
          </SpecularButton>
        )}
      </ResetCard>
    );
  }

  return (
    <ResetCard heading={form.type === "invite" ? TITLES.setFirst : TITLES.setNew}>
      <form noValidate onSubmit={form.submit} className="flex flex-col gap-5">
        <Field
          id="new-password"
          label="New password"
          hint={PASSWORD_HINT}
          type={form.shown ? "text" : "password"}
          name="password"
          autoComplete="new-password"
          value={form.password}
          readOnly={form.busy}
          onChange={(event) => form.setPassword(event.target.value)}
          error={form.fieldErrors.password}
          inputRef={form.passwordRef}
          action={
            <button
              type="button"
              onClick={form.toggleShown}
              aria-label={form.shown ? "Hide passwords" : "Show passwords"}
              aria-pressed={form.shown}
              className="absolute top-0.5 right-0.5 grid size-11 place-items-center rounded-lg text-ink focus-visible:outline-2 focus-visible:outline-ink"
            >
              <ShowIcon aria-hidden className="size-4" />
            </button>
          }
        />
        <Field
          id="new-password-again"
          label="New password again"
          type={form.shown ? "text" : "password"}
          name="password-again"
          autoComplete="new-password"
          value={form.again}
          readOnly={form.busy}
          onChange={(event) => form.setAgain(event.target.value)}
          error={form.fieldErrors.again}
          inputRef={form.againRef}
        />
        <SpecularButton {...NAVY_SPECULAR} style={SIZE} type="submit" disabled={form.busy}>
          {form.busy ? (
            <>
              <Spinner />
              Setting…
            </>
          ) : (
            "Set password"
          )}
        </SpecularButton>
        {/* Screen readers hear the loading state here: a changing button name is not always read. */}
        <p role="status" className="sr-only">
          {form.busy ? "Setting your password…" : ""}
        </p>
      </form>
    </ResetCard>
  );
}
