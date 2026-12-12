import type { Metadata } from "next";
import { BrandHeader } from "@/common/ui/brand/BrandHeader";
import { ForgotPassword } from "@/components/auth/PasswordReset";

export const metadata: Metadata = { title: "Forgot password | FinThropic" };

// Guest area: no session needed (#238). The page only composes component packages and shared UI,
// and makes no API calls.
export default function ForgotPasswordPage() {
  return (
    <div className="relative flex min-h-svh flex-col overflow-x-clip bg-white text-ink">
      <BrandHeader homeHref="/" />
      <main className="mx-auto flex w-full max-w-[88rem] flex-1 flex-col items-center justify-center px-5 pt-36 pb-12 sm:px-8 sm:pt-28">
        <ForgotPassword />
      </main>
    </div>
  );
}
