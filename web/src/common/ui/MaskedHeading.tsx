"use client";

// Adapted from React Bits MaskedHeading (https://reactbits.dev/r/MaskedHeading-TS-TW.json),
// 2026-12-01. Copyright (c) 2026 David Haz. MIT + Commons Clause: see THIRD_PARTY_NOTICES.md.
//
// Letters are windows onto artwork that drifts and leans away from the pointer. Kept from the
// original: measuring each glyph, the SVG clip path, drift and parallax. Changed: several fills, one
// clip per fill, so words keep their own colours; explicit lines; font size comes from CSS; plain
// coloured text until the mask is ready (and without script); removed GSAP and its entrance reveals,
// video, spotlight and outline.

import { useEffect, useId, useRef } from "react";
import type { CSSProperties } from "react";

export interface MaskedFill {
  /** Shown before the mask is ready, so the heading is always readable. */
  color: string;
  /** Artwork seen through the letters. */
  src: string;
}

export interface MaskedWord {
  text: string;
  /** Index into `fills`. */
  fill: number;
}

interface MaskedHeadingProps {
  lines: MaskedWord[][];
  fills: MaskedFill[];
  /** Typography goes here; the heading inherits it. */
  className?: string;
  /** Pixels the artwork wanders on its own. */
  drift?: number;
  /** Pixels the artwork moves against the pointer. */
  parallax?: number;
  /** How much larger than the heading the artwork is drawn, so its edges never show. */
  fillScale?: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const MaskedHeading = ({
  lines,
  fills,
  className = "",
  drift = 26,
  parallax = 24,
  fillScale = 1.3,
}: MaskedHeadingProps) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const id = `mh-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const words = lines.flat();

  // Place one SVG <text> over every character of the real heading.
  useEffect(() => {
    const root = rootRef.current;
    const heading = headingRef.current;
    if (!root || !heading) return;
    let alive = true;

    const measure = () => {
      if (!alive) return;
      const style = window.getComputedStyle(heading);
      const ratio = root.offsetWidth
        ? root.getBoundingClientRect().width / root.offsetWidth || 1
        : 1;
      const total = root.querySelectorAll("[data-glyph]").length;
      const range = document.createRange();
      let placed = 0;
      heading.querySelectorAll<HTMLElement>("[data-word]").forEach((word, w) => {
        const node = word.firstChild;
        const baseline = word.querySelector<HTMLElement>("i");
        if (!(node instanceof Text) || !baseline) return;
        const box = word.getBoundingClientRect();
        let offset = 0;
        Array.from(node.data).forEach((char, c) => {
          range.setStart(node, offset);
          offset += char.length;
          range.setEnd(node, offset);
          const rect = range.getBoundingClientRect();
          const glyph = root.querySelector<SVGTextElement>(`[data-order="${w}.${c}"]`);
          if (!glyph || rect.width === 0) return;
          glyph.setAttribute("x", (word.offsetLeft + (rect.left - box.left) / ratio).toFixed(2));
          glyph.setAttribute("y", String(baseline.offsetTop));
          Object.assign(glyph.style, {
            fontFamily: style.fontFamily,
            fontSize: style.fontSize,
            fontWeight: style.fontWeight,
            letterSpacing: style.letterSpacing,
          });
          placed += 1;
        });
      });
      // Only hide the plain text once every letter has a window to show through.
      root.dataset.masked = String(placed > 0 && placed === total);
    };

    const resize = new ResizeObserver(measure);
    resize.observe(root);
    document.fonts?.ready.then(measure).catch(() => {});
    measure();
    return () => {
      alive = false;
      resize.disconnect();
    };
  }, [lines]);

  // Drift and parallax. Still under reduced motion; paused while the heading is off screen.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const art = () => root.querySelectorAll<HTMLElement>("[data-art]");
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const offset = { x: 0, y: 0, targetX: 0, targetY: 0 };
    let frame = 0;
    let last = 0;
    let clock = 0;
    let visible = true;

    const place = () => {
      const maxX = ((fillScale - 1) / 2) * root.clientWidth;
      const maxY = ((fillScale - 1) / 2) * root.clientHeight;
      const x = clamp(offset.x, -maxX, maxX).toFixed(2);
      const y = clamp(offset.y, -maxY, maxY).toFixed(2);
      art().forEach((layer, i) => {
        // Neighbouring fills move in opposite directions, so the motion is easier to see.
        const sign = i % 2 === 0 ? 1 : -1;
        layer.style.transform = `translate3d(${sign * Number(x)}px, ${sign * Number(y)}px, 0) scale(${fillScale})`;
      });
    };

    const tick = (now: number) => {
      frame = 0;
      const delta = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      clock += delta;
      const ease = 1 - Math.exp(-delta / 0.18);
      offset.x += (offset.targetX + Math.sin(clock * 0.9) * drift - offset.x) * ease;
      offset.y += (offset.targetY + Math.cos(clock * 0.7) * drift * 0.6 - offset.y) * ease;
      place();
      if (visible) frame = requestAnimationFrame(tick);
    };

    const wake = () => {
      if (frame || reduce) return;
      last = 0;
      frame = requestAnimationFrame(tick);
    };

    const onMove = (event: PointerEvent) => {
      const box = root.getBoundingClientRect();
      const x = ((event.clientX - box.left) / (box.width || 1)) * 2 - 1;
      const y = ((event.clientY - box.top) / (box.height || 1)) * 2 - 1;
      offset.targetX = clamp(x, -1, 1) * -parallax;
      offset.targetY = clamp(y, -1, 1) * -parallax;
    };
    const onLeave = () => {
      offset.targetX = 0;
      offset.targetY = 0;
    };

    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) wake();
    });
    observer.observe(root);
    root.addEventListener("pointermove", onMove);
    root.addEventListener("pointerleave", onLeave);
    place();
    wake();
    return () => {
      cancelAnimationFrame(frame);
      frame = 0;
      observer.disconnect();
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerleave", onLeave);
    };
  }, [drift, parallax, fillScale]);

  return (
    <div ref={rootRef} className={`group/mh relative ${className}`.trim()}>
      <h1 ref={headingRef} className="m-0 [font:inherit] [letter-spacing:inherit]">
        {lines.map((line, lineIndex) => (
          <span key={lineIndex} className="block">
            {line.map((word, wordIndex) => (
              <span key={wordIndex}>
                <span
                  data-word
                  className="inline-block whitespace-pre text-(--mh-color) group-data-[masked=true]/mh:text-transparent"
                  style={{ "--mh-color": fills[word.fill].color } as CSSProperties}
                >
                  {word.text}
                  <i className="inline-block h-0 w-0" />
                </span>{" "}
              </span>
            ))}
          </span>
        ))}
      </h1>

      <svg className="absolute h-0 w-0 overflow-hidden" aria-hidden="true" focusable="false">
        <defs>
          {fills.map((_, fill) => (
            <clipPath key={fill} id={`${id}-${fill}`} clipPathUnits="userSpaceOnUse">
              {/* Every glyph in reading order, so the measuring above can walk them in step. */}
              {words.flatMap((word, w) =>
                word.fill === fill
                  ? Array.from(word.text).map((char, c) => (
                      <text key={`${w}-${c}`} data-glyph data-order={`${w}.${c}`}>
                        {char}
                      </text>
                    ))
                  : [],
              )}
            </clipPath>
          ))}
        </defs>
      </svg>

      {fills.map((fill, index) => (
        <span
          key={index}
          aria-hidden="true"
          className="pointer-events-none invisible absolute inset-0 block group-data-[masked=true]/mh:visible"
          style={{ clipPath: `url(#${id}-${index})` }}
        >
          {/* A plain img: the artwork is a small inline SVG, and next/image adds nothing to it. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            data-art
            src={fill.src}
            alt=""
            draggable={false}
            className="absolute inset-0 block h-full w-full object-cover select-none will-change-transform"
          />
        </span>
      ))}
    </div>
  );
};

export default MaskedHeading;
