"use client";

import { ArrowRight, Eye, EyeOff, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { BRAND_FILLS, INK, NAVY } from "@/common/ui/brand/fills";
import { FloatingLogo } from "@/common/ui/brand/FloatingLogo";
import { Reveal } from "@/common/ui/brand/Reveal";
import { useRootScale } from "@/common/ui/useRootScale";
import { Card } from "@/common/ui/card";
import MaskedHeading, { type MaskedWord } from "@/common/ui/MaskedHeading";
import SlingButton from "./sub-components/SlingButton";
import { TextField } from "./sub-components/TextField";
import { useSignIn } from "./hooks/useSignIn.hook";

// Outside the component, so the heading is not measured again on every key press.
const TITLE: MaskedWord[][] = [
  [
    { text: "Use", fill: NAVY },
    { text: "your", fill: NAVY },
    { text: "group", fill: INK },
    { text: "account", fill: INK },
  ],
];

// Package entry: view only. Sign-in form (PBI-042.1, PBI-042.3). Design: docs/design/DESIGN.md.
// Email and password only; there is no registration. Beside the form, the floating logo fills with
// colour as the two fields are finished.
export function SignIn() {
  const form = useSignIn();
  const scale = useRootScale();
  const ShowIcon = form.passwordShown ? EyeOff : Eye;

  return (
    <div className="grid w-full justify-items-center gap-8 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-center lg:gap-10">
      <Reveal delay={200} className="w-full max-w-md lg:col-start-1 lg:row-start-1">
        <Card className="gap-5 overflow-visible rounded-[2rem] bg-white p-6 text-base text-ink sm:p-8">
          <div className="flex flex-col gap-2">
            <MaskedHeading
              lines={TITLE}
              fills={BRAND_FILLS}
              className="text-3xl leading-[1.15] font-bold tracking-tight sm:text-4xl"
              drift={16}
              parallax={14}
            />
          </div>

          <form noValidate onSubmit={form.submit} className="flex flex-col gap-4">
            <TextField
              id="sign-in-email"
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
              onBlur={form.finishEmail}
              error={form.fieldErrors.email}
              inputRef={form.emailRef}
            />
            <TextField
              id="sign-in-password"
              label="Password"
              type={form.passwordShown ? "text" : "password"}
              name="password"
              autoComplete="current-password"
              value={form.password}
              readOnly={form.busy}
              onChange={(event) => form.setPassword(event.target.value)}
              onBlur={form.finishPassword}
              error={form.fieldErrors.password}
              inputRef={form.passwordRef}
              action={
                <button
                  type="button"
                  onClick={form.togglePassword}
                  aria-label={form.passwordShown ? "Hide password" : "Show password"}
                  className="absolute top-0.5 right-0.5 grid size-11 place-items-center rounded-lg text-ink focus-visible:outline-2 focus-visible:outline-ink"
                >
                  <ShowIcon aria-hidden className="size-4" />
                </button>
              }
            />
            <Link
              href="/forgot-password"
              className="-my-2 inline-flex min-h-11 items-center self-end text-sm font-medium underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ink"
            >
              Forgot password?
            </Link>
            {/* React Bits Sling Button: click, tap or Enter signs in, and so does pulling the pad back
              and letting go. The words under it say what it does. */}
            <div className="mt-3 flex flex-col items-center gap-3">
              <SlingButton
                size={64 * scale}
                ariaLabel={form.busy ? "Signing in" : "Sign in"}
                hint="Press Enter to sign in, or pull the button back and let go."
                disabled={form.busy || form.locked}
              >
                {form.busy ? (
                  <LoaderCircle aria-hidden className="size-6 motion-safe:animate-spin" />
                ) : (
                  <ArrowRight aria-hidden className="size-6" />
                )}
              </SlingButton>
              {/* The extra room keeps the words clear of the ring around the pad. */}
              <p aria-hidden="true" className="mt-1 text-center font-semibold">
                {form.busy ? "Signing in…" : "Sign in"}
              </p>
              {/* Screen readers hear the loading state here: a changing button name is not always read. */}
              <p role="status" className="sr-only">
                {form.busy ? "Signing in…" : ""}
              </p>
            </div>
          </form>

          <p className="border-t pt-4 text-sm text-ink-muted">
            Accounts are created by the club&apos;s Executive Board.
          </p>
        </Card>
      </Reveal>

      {/* The progress logo: above the form on narrow screens, beside it from 1024 px. */}
      <div className="order-first lg:order-none lg:col-start-2 lg:row-start-1">
        <FloatingLogo className="w-40 sm:w-56 lg:w-[28rem] xl:w-[36rem]" progress={form.progress} />
      </div>
    </div>
  );
}
