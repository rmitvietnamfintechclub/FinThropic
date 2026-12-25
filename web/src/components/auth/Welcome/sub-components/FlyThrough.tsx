"use client";

import Lightning from "./effects/Lightning";
import { useMotion } from "../hooks/useMotion.hook";
import { MoltenMark } from "./MoltenMark";
import "./styles/fly-through.css";

/** Lightning, a sentence that rushes past the reader, then the logo in liquid metal (MoltenMark). */
export function FlyThrough() {
  const paused = useMotion((state) => state.paused);
  return (
    <div className="fly">
      <div className="fly-view relative flex h-svh items-center justify-center overflow-clip">
        <div aria-hidden className="fly-fade absolute inset-0">
          <div className="fly-storm absolute inset-0">
            {/* No strike on click: quick clicks could flash more than three times a second. */}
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
          </div>
        </div>
        <MoltenMark />
        <h2 className="relative text-center text-[clamp(3.25rem,11.5vw,11rem)] leading-[0.88] font-bold tracking-[-0.055em]">
          <span className="fly-line block">Answers</span>{" "}
          <span className="fly-line block text-brand-gold">you can check</span>{" "}
          <span className="fly-line block">yourself</span>
        </h2>
      </div>
    </div>
  );
}
