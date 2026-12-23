"use client";

import Image from "next/image";
import Link from "next/link";
import GlassSurface from "@/common/ui/GlassSurface";
import { ClubName } from "./ClubName";
import { Reveal } from "./Reveal";
import { useClock } from "./useClock";

/**
 * A bar of clear glass (React Bits GlassSurface): the club name on the left, the visitor's date and
 * time on the right. With `homeHref`, the name is a link back to the welcome page.
 * `tint` is the glass colour; over dark ground it must be light, because the text is dark.
 */
export function BrandHeader({ homeHref, tint }: { homeHref?: string; tint?: string }) {
  const clock = useClock();
  const name = (
    <>
      <Image
        src="/brand/fintech-club-mark.png"
        alt=""
        width={28}
        height={28}
        unoptimized
        className="size-7"
      />
      {/* Two lines on phones, one from 640 px. */}
      <span>
        <ClubName partClassName="block sm:inline" />
      </span>
    </>
  );
  const nameClass = "flex min-h-12 items-center gap-2 text-sm leading-tight font-bold sm:text-lg";

  return (
    <header className="absolute inset-x-0 top-0 z-20 px-2 pt-2 sm:px-4 sm:pt-3">
      <Reveal delay={150} y={-14}>
        <GlassSurface tint={tint} className="mx-auto max-w-[88rem]">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2 sm:px-4">
            {homeHref ? (
              <Link
                href={homeHref}
                className={`${nameClass} rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink`}
              >
                {name}
              </Link>
            ) : (
              <p className={nameClass}>{name}</p>
            )}
            <p className="ml-auto flex min-h-10 items-center rounded-full border bg-white/55 px-3 text-xs font-medium tabular-nums sm:min-h-12 sm:px-4">
              {clock || "Local time"}
            </p>
          </div>
        </GlassSurface>
      </Reveal>
    </header>
  );
}
