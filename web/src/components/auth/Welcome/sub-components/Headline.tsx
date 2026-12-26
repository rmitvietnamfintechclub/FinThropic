"use client";

import { useMotion } from "../hooks/useMotion.hook";
import { Letters } from "./Letters";

/** The promise. A glint keeps crossing its gold line. */
export function Headline() {
  const paused = useMotion((state) => state.paused);
  return (
    <h2
      data-paused={paused}
      className="headline text-[clamp(2.375rem,6.2vw,4.75rem)] leading-[0.98] font-bold tracking-[-0.045em]"
    >
      <Letters text="Every club answer," className="block" />{" "}
      <Letters text="with its source." className="headline-gold block text-brand-gold" />
    </h2>
  );
}
