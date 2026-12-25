"use client";

import Image from "next/image";
import Link from "next/link";
import { useCleanAddress } from "../hooks/useWelcome.hook";

// Lies over the navy first screen. The logo has dark parts, so it sits on a white tile.
export function SiteHeader() {
  useCleanAddress();
  return (
    <header className="absolute inset-x-0 top-0 z-10 text-white">
      <div className="mx-auto flex h-20 max-w-[80rem] items-center justify-between px-5 sm:px-8">
        <p className="flex items-center gap-2.5 text-lg font-semibold tracking-tight">
          <Image
            src="/brand/finthropic-mark.png"
            alt=""
            width={40}
            height={40}
            loading="eager"
            className="size-10 rounded-lg bg-white object-contain p-1.5"
          />
          FinThropic
        </p>
        <Link
          href="/sign-in"
          className="inline-flex min-h-11 items-center rounded-full border border-white/40 bg-(--night) px-5 text-sm font-medium transition-colors hover:border-white hover:bg-white hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Sign in
        </Link>
      </div>
    </header>
  );
}
