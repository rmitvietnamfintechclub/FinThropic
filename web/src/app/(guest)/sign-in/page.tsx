import type { Metadata } from "next";
import { BrandHeader } from "@/common/ui/brand/BrandHeader";
import { SignIn } from "@/components/auth/SignIn";

export const metadata: Metadata = { title: "Sign in | FinThropic" };

// Guest area: no session needed. The page only composes component packages and shared UI, and makes
// no API calls. The package lays out the form and its progress logo.
export default function SignInPage() {
  return (
    <div className="relative flex min-h-svh flex-col overflow-x-clip bg-white text-ink">
      <BrandHeader homeHref="/" />
      <main className="mx-auto flex w-full max-w-[88rem] flex-1 flex-col justify-center px-5 pt-36 pb-12 sm:px-8 sm:pt-28">
        <SignIn />
      </main>
    </div>
  );
}
