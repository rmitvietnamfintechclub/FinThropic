"use client";

import { ArrowDown } from "lucide-react";
import Image from "next/image";
import type { MouseEvent } from "react";
import { useMotion } from "../hooks/useMotion.hook";
import Lightning from "./effects/Lightning";
import { Letters } from "./Letters";
import { MoltenMark } from "./MoltenMark";
import { PauseButton } from "./PauseButton";
import { PillLink } from "./PillLink";
import "./styles/opening.css";

const toNextSection = (event: MouseEvent<HTMLElement>) => {
  const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  event.currentTarget
    .closest("section")
    ?.nextElementSibling?.scrollIntoView({ behavior: calm ? "auto" : "smooth" });
};

/** The first screen: the logo is born out of a drop of metal, then what FinThropic is. */
export function Opening() {
  const paused = useMotion((state) => state.paused);
  const started = useMotion((state) => state.started);
  return (
    <section className="opening relative bg-(--night) text-white">
      <div className="opening-view relative h-svh min-h-[36rem] overflow-clip">
        <div aria-hidden className="opening-storm absolute inset-0">
          {/* No strike on click: quick clicks could flash more than three times a second. */}
          {started ? (
            <Lightning
              color="#5b78ff"
              bolts={3}
              spread={0.75}
              branches={0.8}
              size={1.1}
              glow={1.3}
              intensity={1.2}
              speed={0.7}
              flicker={0.25}
              fade={0.15}
              clickStrike={false}
              paused={paused}
              dpr={1}
            />
          ) : null}
        </div>
        <MoltenMark />
        <Image
          src="/brand/finthropic-mark.png"
          alt=""
          width={338}
          height={300}
          className="opening-logo absolute top-[34.5%] left-1/2 h-auto w-44 -translate-1/2 rounded-3xl bg-white p-6 sm:w-56"
        />
        <div className="opening-words absolute inset-x-0 bottom-0 flex flex-col items-center px-5 pb-[max(1.5rem,5svh)] text-center">
          <h1 className="opening-name text-[clamp(3.25rem,min(11vw,14svh),8rem)] leading-[0.95] font-bold tracking-[-0.055em]">
            <Letters text="FinThropic" />
          </h1>
          <div className="opening-rest flex flex-col items-center gap-5">
            <p className="mt-3 max-w-[46ch] text-base leading-relaxed text-balance text-[#e3e8ff] sm:text-lg">
              The RMIT Vietnam FinTech Club&apos;s assistant. It answers members from the
              club&apos;s own documents and shows the passage behind each answer.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <PillLink href="/sign-in">Sign in</PillLink>
              <button
                type="button"
                onClick={toNextSection}
                className="inline-flex h-12 cursor-pointer items-center gap-2 rounded-full border border-white/40 bg-(--night)/70 px-5 text-sm font-medium transition-colors hover:border-white hover:bg-white hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                See how it works
                <ArrowDown aria-hidden className="size-4" />
              </button>
            </div>
          </div>
        </div>
        <PauseButton place="top-24 sm:top-auto sm:bottom-4" />
      </div>
    </section>
  );
}
