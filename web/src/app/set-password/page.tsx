import type { Metadata } from "next";
import { BrandHeader } from "@/common/ui/brand/BrandHeader";
import { SetPassword } from "@/components/auth/PasswordReset";

export const metadata: Metadata = { title: "Set password | FinThropic" };

/** The first value of a query parameter, if any. */
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

// No session needed, and none checked (#238): this page is outside the (guest) route group on
// purpose, so a browser signed in to another account can still use a link meant for this one. The
// proxy does not guard it either. Opened from the link in a reset email
// (supabase/templates/recovery.html) or an invitation. The page passes the link's `token_hash` and
// `type` on as they are; the package checks them, and the server checks the token with Supabase
// Auth only when the new password is sent.

// The page needs the link's query before it can show anything, and it is only ever opened from an
// email, never by a navigation inside the app, so it waits for the query instead of streaming.
export const instant = false;

export default async function SetPasswordPage({ searchParams }: PageProps<"/set-password">) {
  const query = await searchParams;
  return (
    <div className="relative flex min-h-svh flex-col overflow-x-clip bg-white text-ink">
      <BrandHeader homeHref="/" />
      <main className="mx-auto flex w-full max-w-[88rem] flex-1 flex-col items-center justify-center px-5 pt-36 pb-12 sm:px-8 sm:pt-28">
        <SetPassword tokenHash={first(query.token_hash)} type={first(query.type)} />
      </main>
    </div>
  );
}
