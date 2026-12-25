"use client";

import PrismaticBurst from "./effects/PrismaticBurst";
import { useAfterIntro, useMotion } from "../hooks/useMotion.hook";
import "./styles/blast.css";

const COLORS = ["#ffc23d", "#ffcf5c", "#ffffff", "#2f4bff", "#5b78ff", "#ffffff", "#ffc23d"];

/** Gold and blue rays out of one point, `rise` pixels above the middle. A click sends out more. */
export function Rays({ rise = 0 }: { rise?: number }) {
  const ready = useAfterIntro();
  const paused = useMotion((state) => state.paused);
  if (!ready) return null;
  return (
    <PrismaticBurst
      colors={COLORS}
      intensity={3.4}
      speed={0.4}
      rayCount={26}
      rayWidth={0.8}
      grain={0}
      glow={1}
      offset={{ y: rise }}
      dpr={1}
      paused={paused}
    />
  );
}

/** The white-gold flash and its two shock waves. Goes over any scrim, which would turn it grey. */
export function Blast() {
  if (!useAfterIntro()) return null;
  return (
    <>
      <div className="hero-core" />
      <div className="hero-ring" />
      <div className="hero-ring" />
    </>
  );
}
