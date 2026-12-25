"use client";

import { useAfterIntro, useMotion } from "../hooks/useMotion.hook";
import { Letters } from "./Letters";

/** The h1: its letters are thrown out of the blast, then a glint keeps crossing the gold line. */
export function Headline() {
  const ready = useAfterIntro();
  const paused = useMotion((state) => state.paused);
  return (
    <h1
      data-blast={ready ? "on" : "wait"}
      data-paused={paused}
      className="headline text-[clamp(2.375rem,6.2vw,4.75rem)] leading-[0.98] font-bold tracking-[-0.045em]"
    >
      <Letters text="Every club answer," className="block" />{" "}
      <Letters text="with its source." className="headline-gold block text-brand-gold" />
    </h1>
  );
}
