"use client";

import Image from "next/image";
import GlassSurface from "@/common/ui/GlassSurface";
import { useCleanAddress, useClock } from "../useWelcome.hook";
import { ClubName } from "./ClubName";
import { Reveal } from "./Reveal";

// A bar of clear glass (React Bits GlassSurface): the name on the left and the visitor's date
// and time on the right. Sign in lives in the hero.
export function SiteHeader() {
  const clock = useClock();
  useCleanAddress();
  return (
    <header className="absolute inset-x-0 top-0 z-20 px-2 pt-2 sm:px-4 sm:pt-3">
      <Reveal delay={150} y={-14}>
        <GlassSurface className="mx-auto max-w-[88rem]">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2 sm:px-4">
            <p className="flex min-h-12 items-center gap-2 text-sm leading-tight font-bold sm:text-lg">
              <Image src="/brand/fintech-club-mark.png" alt="" width={28} height={28} unoptimized />
              {/* Two lines on phones, one from 640 px. */}
              <span>
                <ClubName partClassName="block sm:inline" />
              </span>
            </p>
            <p className="ml-auto flex min-h-10 items-center rounded-full border bg-white/55 px-3 text-xs font-medium tabular-nums sm:min-h-12 sm:px-4">
              {clock || "Local time"}
            </p>
          </div>
        </GlassSurface>
      </Reveal>
    </header>
  );
}
