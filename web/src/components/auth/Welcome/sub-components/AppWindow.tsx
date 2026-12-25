"use client";

import { useState, type ReactNode } from "react";
import ElectricBorder from "./effects/ElectricBorder";
import { useAutoplay, useMotion } from "../hooks/useMotion.hook";

/**
 * The app at work: a film of the real chat over `picture`, which stays for reduced motion, for a
 * browser that will not play, and for screen readers.
 */
export function AppWindow({ picture }: { picture: ReactNode }) {
  const ref = useAutoplay();
  const [playing, setPlaying] = useState(false);
  const paused = useMotion((state) => state.paused);
  const opened = useMotion((state) => state.opened);
  const app = (
    <div className="relative overflow-hidden rounded-[16px] bg-white">
      {picture}
      <video
        ref={ref}
        aria-hidden
        muted
        loop
        playsInline
        preload="metadata"
        onPlaying={() => setPlaying(true)}
        className={`absolute inset-0 size-full object-cover transition-opacity duration-500 ${playing ? "" : "opacity-0"}`}
      >
        <source src="/welcome/chat.mp4" type="video/mp4" media="(min-width: 1024px)" />
        <source src="/welcome/chat-phone.mp4" type="video/mp4" />
      </video>
    </div>
  );
  if (!opened) return app;
  return (
    <ElectricBorder
      color="#e4b550"
      borderRadius={16}
      speed={paused ? 0 : 0.8}
      arcs={0}
      chaos={0.25}
      spread={0.3}
      glow={0.35}
      flicker={paused ? 0 : 0.3}
    >
      {app}
    </ElectricBorder>
  );
}
