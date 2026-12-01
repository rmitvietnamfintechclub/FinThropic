"use client";

import Image from "next/image";
import { useWaterFill } from "./useWaterFill";
import "./brand.css";

// The still of the logo from the intro video, floating in 3D (docs/design/THEME.md).
const LOGO = { src: "/brand/finthropic-logo.png", width: 624, height: 477 };

/** Darker copies stacked behind the front face give the flat artwork a thickness when it tilts. */
const DEPTH_LAYERS = [5, 4, 3, 2, 1];
const LAYER_GAP_PX = 3;

// "Empty" is the same artwork as a pale silhouette: no colour yet, but the shape stays readable.
const EMPTY_FRONT = "brightness(0) opacity(0.1)";
const EMPTY_DEPTH = "brightness(0) opacity(0.03)";

/** Colour layers start empty; useWaterFill then moves their clip path. */
const DRY = "inset(100% 0 0 0)";

/**
 * `className` sets the width. Without `progress` the logo is in full colour. With `progress`
 * (0 to 1) it starts as an empty silhouette and colour rises in it from the bottom like water.
 */
export function FloatingLogo({ className, progress }: { className: string; progress?: number }) {
  const filling = progress !== undefined;
  const ref = useWaterFill<HTMLDivElement>(progress);
  const depthAt = (layer: number) => `translateZ(${-layer * LAYER_GAP_PX}px)`;
  /** A copy of the artwork lying just in front of the empty face, cut along the water line. */
  const waterCopy = (water: "front" | "back" | "light", z: number, filter?: string) => (
    <Image
      {...LOGO}
      alt=""
      aria-hidden
      loading="eager"
      unoptimized
      data-water={water}
      className={`absolute inset-0 h-auto w-full ${water === "light" ? "brand-water-light" : ""}`}
      // Each copy has its own depth, so they never fight for the same plane.
      style={{ transform: `translateZ(${z}px)`, clipPath: DRY, filter }}
    />
  );

  return (
    <div ref={ref} className={className} data-progress={filling ? progress : undefined}>
      <div className="brand-stage">
        <div className="brand-float">
          {filling &&
            DEPTH_LAYERS.map((layer) => (
              <Image
                key={`empty-${layer}`}
                {...LOGO}
                alt=""
                aria-hidden
                loading="eager"
                unoptimized
                className="brand-depth"
                style={{ transform: depthAt(layer), filter: EMPTY_DEPTH }}
              />
            ))}
          {DEPTH_LAYERS.map((layer) => (
            <Image
              key={layer}
              {...LOGO}
              alt=""
              aria-hidden
              loading="eager"
              unoptimized
              data-water={filling ? "front" : undefined}
              className="brand-depth"
              style={{ transform: depthAt(layer), clipPath: filling ? DRY : undefined }}
            />
          ))}
          {/* The front face. The liquid reveal lines its white copy up with this one. */}
          <Image
            {...LOGO}
            data-hero-logo
            alt="FinThropic logo"
            loading="eager"
            unoptimized
            className="relative h-auto w-full"
            style={filling ? { filter: EMPTY_FRONT } : undefined}
          />
          {filling && (
            <>
              {waterCopy("back", 0.4, "opacity(0.45)")}
              {waterCopy("front", 0.8)}
              {/* Pale bands drifting through the colour, so a full logo still flows. */}
              {waterCopy("light", 1.2, "brightness(0) invert(1) opacity(0.28)")}
            </>
          )}
        </div>
      </div>
      <div aria-hidden className="brand-shadow" />
    </div>
  );
}
