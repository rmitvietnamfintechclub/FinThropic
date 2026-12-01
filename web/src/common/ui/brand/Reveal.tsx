"use client";

import type { CSSProperties, ReactNode } from "react";
import { useReveal } from "./useReveal";
import "./brand.css";

const motion = (delay: number, y?: number) =>
  ({
    "--delay": `${delay}ms`,
    ...(y === undefined ? {} : { "--y": `${y}px` }),
  }) as CSSProperties;

/** Fades and slides its children in, once, when they scroll into view. */
export function Reveal({
  children,
  className = "",
  delay = 0,
  y,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
  y?: number;
}) {
  const ref = useReveal<HTMLDivElement>();
  return (
    <div ref={ref} className={`brand-reveal ${className}`} style={motion(delay, y)}>
      {children}
    </div>
  );
}

/**
 * A heading whose parts (lines, or words) slide up one after another. The parts stay real text
 * separated by spaces, so screen readers get one normal sentence.
 */
export function RevealText({
  as: Heading,
  parts,
  className,
  delay = 0,
  stagger,
  block = false,
  mutedFrom = parts.length,
}: {
  as: "h1" | "h2";
  parts: string[];
  className: string;
  delay?: number;
  stagger: number;
  /** True puts each part on its own line. */
  block?: boolean;
  /** Parts from this position on use the muted ink. */
  mutedFrom?: number;
}) {
  const ref = useReveal<HTMLHeadingElement>();
  return (
    <Heading ref={ref} className={className}>
      {parts.map((part, index) => (
        <span key={index} className={block ? "block" : undefined}>
          <span className={`brand-part ${index >= mutedFrom ? "text-ink-muted" : ""}`}>
            <span style={motion(delay + index * stagger)}>{part}</span>
          </span>{" "}
        </span>
      ))}
    </Heading>
  );
}
