"use client";

// Adapted from React Bits GlassSurface (https://reactbits.dev/r/GlassSurface-TS-TW.json),
// 2026-12-01. Copyright (c) 2026 David Haz. MIT + Commons Clause: see THIRD_PARTY_NOTICES.md.
//
// The rim has a faint ink edge, so the glass still shows on a white page.
//
// Kept from the original: the displacement map and SVG filter that bend the backdrop (Chromium
// only), the frosted fallback, the sheen and the bright rim. Changed: a `tint` colour; blur is kept
// together with the refraction; the filter is set straight on the element; removed the WebGL
// renderer, custom shapes and the lint override. Nothing in it moves by itself.

import { useEffect, useId, useRef } from "react";
import type { CSSProperties, ReactNode } from "react";

interface GlassSurfaceProps {
  children?: ReactNode;
  className?: string;
  /** Corner radius in px. */
  radius?: number;
  /** The glass colour. Give it an alpha, so the page shows through. */
  tint?: string;
  /** Frosting in px. */
  blur?: number;
  /** How far the edges bend the backdrop. 0 turns refraction off. */
  distortion?: number;
}

const CHANNEL_OFFSETS = [0, 10, 20];
const CHANNEL_MATRICES = [
  "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0",
  "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0",
  "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0",
];

const SHEEN =
  "linear-gradient(135deg, rgb(255 255 255 / 0.5) 0%, transparent 42%, transparent 64%, rgb(255 255 255 / 0.25) 100%)";
const RIM =
  "linear-gradient(150deg, rgb(255 255 255 / 0.95), rgb(23 23 23 / 0.12) 45%, rgb(23 23 23 / 0.1) 60%, rgb(255 255 255 / 0.8))";
const RING = "linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)";

/** Red and blue ramps that fade out in a soft middle, so only the edges bend what is behind. */
function displacementMap(width: number, height: number, radius: number): string {
  const edge = Math.min(width, height) * 0.035;
  const rect = `x="0" y="0" width="${width}" height="${height}" rx="${radius}"`;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
    `<linearGradient id="r" x1="100%" x2="0%"><stop offset="0" stop-color="#0000"/><stop offset="1" stop-color="red"/></linearGradient>` +
    `<linearGradient id="b" x1="0%" x2="0%" y2="100%"><stop offset="0" stop-color="#0000"/><stop offset="1" stop-color="blue"/></linearGradient>` +
    `<rect width="${width}" height="${height}" fill="black"/>` +
    `<rect ${rect} fill="url(#r)"/><rect ${rect} fill="url(#b)" style="mix-blend-mode:difference"/>` +
    `<rect x="${edge}" y="${edge}" width="${width - edge * 2}" height="${height - edge * 2}" rx="${radius}" fill="hsl(0 0% 50% / 0.93)" style="filter:blur(11px)"/>` +
    `</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** Safari and Firefox accept the syntax of an SVG backdrop filter but do not draw it. */
function drawsSvgBackdrop(): boolean {
  const agent = navigator.userAgent;
  const webkitOnly = /Safari/.test(agent) && !/Chrome/.test(agent);
  return !webkitOnly && !/Firefox/.test(agent);
}

const GlassSurface = ({
  children,
  className = "",
  radius = 24,
  tint = "rgb(255 255 255 / 0.12)",
  blur = 12,
  distortion = -180,
}: GlassSurfaceProps) => {
  const filterId = `glass-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const surfaceRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<SVGFEImageElement>(null);

  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface || distortion === 0 || !drawsSvgBackdrop()) return;
    const draw = () => {
      const { offsetWidth: width, offsetHeight: height } = surface;
      if (!width || !height) return;
      mapRef.current?.setAttribute("href", displacementMap(width, height, radius));
      // Refraction first, then a lighter frost on top of it. The frosted style set in JSX stays
      // in place if the browser rejects this value.
      surface.style.backdropFilter = `url(#${filterId}) blur(${blur / 2}px) saturate(1.5)`;
    };
    const resize = new ResizeObserver(draw);
    resize.observe(surface);
    draw();
    return () => resize.disconnect();
  }, [blur, distortion, filterId, radius]);

  const frost = `blur(${blur}px) saturate(1.5)`;
  return (
    <div
      ref={surfaceRef}
      className={`relative ${className}`.trim()}
      style={{
        borderRadius: radius,
        background: tint,
        backdropFilter: frost,
        WebkitBackdropFilter: frost,
        boxShadow:
          "inset 0 1px 0 rgb(255 255 255 / 0.85), inset 0 0 12px 3px rgb(255 255 255 / 0.35), 0 8px 24px rgb(23 23 23 / 0.06)",
      }}
    >
      <svg aria-hidden="true" className="pointer-events-none absolute h-0 w-0 overflow-hidden">
        <filter
          id={filterId}
          colorInterpolationFilters="sRGB"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
        >
          <feImage
            ref={mapRef}
            x="0"
            y="0"
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            result="map"
          />
          {/* Each colour bends by a slightly different amount, like light through glass. */}
          {CHANNEL_OFFSETS.map((offset, i) => (
            <feDisplacementMap
              key={`bend-${i}`}
              in="SourceGraphic"
              in2="map"
              scale={distortion + offset}
              xChannelSelector="R"
              yChannelSelector="G"
              result={`bent-${i}`}
            />
          )).flatMap((bend, i) => [
            bend,
            <feColorMatrix
              key={`channel-${i}`}
              in={`bent-${i}`}
              type="matrix"
              values={CHANNEL_MATRICES[i]}
              result={`channel-${i}`}
            />,
          ])}
          <feBlend in="channel-0" in2="channel-1" mode="screen" result="two" />
          <feBlend in="two" in2="channel-2" mode="screen" result="three" />
          <feGaussianBlur in="three" stdDeviation="0.7" />
        </filter>
      </svg>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit]"
        style={{ background: SHEEN }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] p-[1.5px]"
        style={
          {
            background: RIM,
            mask: RING,
            WebkitMask: RING,
            maskComposite: "exclude",
            WebkitMaskComposite: "xor",
          } as CSSProperties
        }
      />
      <div className="relative z-[1]">{children}</div>
    </div>
  );
};

export default GlassSurface;
