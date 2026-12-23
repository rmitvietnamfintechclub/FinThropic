"use client";

import Image from "next/image";
import { Pause, Play } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useParticleStage } from "../hooks/useParticleStage.hook";
import "./stage.css";

/**
 * The dark stage. The canvas stays in place while the screens scroll over it, and each screen has its
 * own picture (hooks/particleShapes.ts), so the number of screens must match the number of pictures.
 */
export function ParticleStage({ children }: { children: ReactNode }) {
  const [paused, setPaused] = useState(false);
  const ref = useParticleStage(paused);
  const Icon = paused ? Play : Pause;
  return (
    <div data-stage className="welcome-stage relative bg-[#03071f] text-white">
      <div className="sticky top-0 -mb-[100svh] h-svh overflow-hidden">
        <div aria-hidden className="welcome-grid absolute inset-0" />
        <div aria-hidden className="welcome-flash" />
        <canvas ref={ref} aria-hidden className="absolute inset-0 size-full" />
        <div aria-hidden className="welcome-shade absolute inset-0" />
      </div>
      {/* Not sticky: without particles the logo scrolls away with the first screen. */}
      <div className="absolute inset-x-0 top-0 h-svh">
        <Image
          data-stage-logo
          src="/brand/finthropic-logo.png"
          alt="FinThropic logo"
          width={624}
          height={477}
          loading="eager"
          unoptimized
          className="welcome-still absolute top-[33%] left-1/2 aspect-[2/1] w-[min(17rem,70vw)] object-cover object-top -translate-x-1/2 -translate-y-1/2 md:top-[37%] md:w-[26rem]"
        />
      </div>
      <div className="relative">{children}</div>
      <div className="pointer-events-none sticky bottom-0 z-10 -mt-28 flex h-28 items-start justify-end px-5 sm:px-8">
        <button
          type="button"
          onClick={() => setPaused((value) => !value)}
          aria-label={paused ? "Play the background motion" : "Pause the background motion"}
          className="welcome-pause pointer-events-auto grid size-11 place-items-center rounded-full border border-white/40 bg-[#03071f]/70 transition-colors hover:border-brand-gold hover:text-brand-gold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <Icon aria-hidden className="size-4" />
        </button>
      </div>
    </div>
  );
}
