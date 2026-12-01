"use client";

// Adapted from React Bits SlingButton (https://reactbits.dev/r/SlingButton-TS-TW.json), 2026-12-01.
// Copyright (c) 2026 David Haz. MIT + Commons Clause: see THIRD_PARTY_NOTICES.md.
//
// Kept from the original: the round pad in its well, the stretching bands, the arming arc, the
// spring back and the burst of dots. Changed: the pad is a real submit button, so a click, a tap
// and Enter submit its form natively, and pull-and-release asks the form to submit; the spring is
// written here (no `motion` package) and the icon is passed in (no icon package); no lint override.

import { useCallback, useEffect, useId, useRef } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactNode } from "react";

interface SlingButtonProps {
  /** The icon on the pad. */
  children: ReactNode;
  ariaLabel: string;
  /** Read by screen readers after the name. */
  hint: string;
  disabled?: boolean;
  /** Pad diameter in px. */
  size?: number;
  /** Pull distance that arms the sling. */
  armAt?: number;
  /** The pad can never be pulled further than this. */
  maxPull?: number;
  padColor?: string;
  iconColor?: string;
  accentColor?: string;
  wellColor?: string;
  bandColor?: string;
}

interface Grip {
  id: number;
  startX: number;
  startY: number;
  moved: boolean;
}

const STROKE = 3;
const GAP = 4;
const DOTS = 14;
const FLIGHT = 110;
const SPREAD = (60 * Math.PI) / 180;
const DRAG_SLOP = { mouse: 4, touch: 8 };
// A 0.4 s spring with a little bounce.
const STIFFNESS = ((2 * Math.PI) / 0.4) ** 2;
const DAMPING = (0.8 * 4 * Math.PI) / 0.4;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

const reducedMotion = () =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

const SlingButton = ({
  children,
  ariaLabel,
  hint,
  disabled = false,
  size = 64,
  armAt = 44,
  maxPull = 120,
  padColor = "#020d65",
  iconColor = "#ffffff",
  accentColor = "#e4b550",
  wellColor = "#f6ead0",
  bandColor = "#4a5290",
}: SlingButtonProps) => {
  const wellRadius = size / 2 + GAP + STROKE;
  const padRadius = size / 2 - STROKE / 2;
  const half = wellRadius + STROKE + 2;
  const hintId = useId();

  const buttonRef = useRef<HTMLButtonElement>(null);
  const carrierRef = useRef<HTMLSpanElement>(null);
  const bandsRef = useRef<SVGGElement>(null);
  const bandRef = useRef<SVGPathElement>(null);
  const hotRef = useRef<SVGPathElement>(null);
  const arcRef = useRef<SVGCircleElement>(null);
  const dotRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const iconRef = useRef<HTMLSpanElement>(null);
  const grip = useRef<Grip | null>(null);
  const position = useRef({ x: 0, y: 0 });
  const frame = useRef(0);
  // True for the click the browser fires right after a drag, which must not submit by itself.
  const dragged = useRef(false);

  /** Draws the pad, bands and arc for one pad position. */
  const paint = useCallback(
    (x: number, y: number) => {
      position.current = { x, y };
      const distance = Math.hypot(x, y);
      const power = clamp(distance / armAt, 0, 1);
      if (carrierRef.current) carrierRef.current.style.transform = `translate(${x}px, ${y}px)`;

      let path = "";
      if (distance > 0.5) {
        const angle = Math.atan2(y, x);
        const open = Math.acos(clamp((wellRadius - padRadius) / distance, -1, 1));
        path = [angle + open, angle - open]
          .map((t) => {
            const cos = Math.cos(t);
            const sin = Math.sin(t);
            return `M${wellRadius * cos},${wellRadius * sin}L${x + padRadius * cos},${y + padRadius * sin}`;
          })
          .join("");
      }
      bandRef.current?.setAttribute("d", path);
      hotRef.current?.setAttribute("d", path);
      if (hotRef.current) hotRef.current.style.opacity = String(power);
      if (bandsRef.current) bandsRef.current.style.opacity = String(clamp(distance / 6, 0, 1));
      const arc = arcRef.current;
      if (arc) {
        // The arc grows on the side the shot will leave from.
        const away = (Math.atan2(-y, -x) * 180) / Math.PI;
        arc.setAttribute("stroke-dasharray", `${power} ${1 - power}`);
        arc.setAttribute("stroke-dashoffset", String(power / 2));
        arc.setAttribute("transform", `rotate(${away})`);
        arc.style.opacity = power > 0.01 ? "1" : "0";
      }
    },
    [armAt, padRadius, wellRadius],
  );

  const springHome = useCallback(() => {
    cancelAnimationFrame(frame.current);
    if (reducedMotion()) {
      paint(0, 0);
      return;
    }
    let { x, y } = position.current;
    let speedX = 0;
    let speedY = 0;
    let last = performance.now();
    const step = (now: number) => {
      const delta = Math.min(0.032, (now - last) / 1000);
      last = now;
      speedX += (-STIFFNESS * x - DAMPING * speedX) * delta;
      speedY += (-STIFFNESS * y - DAMPING * speedY) * delta;
      x += speedX * delta;
      y += speedY * delta;
      if (Math.hypot(x, y) < 0.3 && Math.hypot(speedX, speedY) < 5) {
        paint(0, 0);
        return;
      }
      paint(x, y);
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  }, [paint]);

  /** While the pad is pulled, the icon turns to point back at the middle of the well. */
  const aimIcon = (x: number, y: number) => {
    const icon = iconRef.current;
    if (!icon) return;
    // 0 degrees is a right-pointing icon. The turn eases in over the first few pixels.
    const towardsMiddle = (Math.atan2(-y, -x) * 180) / Math.PI;
    icon.style.transition = "none";
    icon.style.transform = `rotate(${towardsMiddle * clamp(Math.hypot(x, y) / 12, 0, 1)}deg)`;
  };

  const relaxIcon = () => {
    const icon = iconRef.current;
    if (!icon) return;
    icon.style.transition = reducedMotion()
      ? "none"
      : "transform 360ms cubic-bezier(0.23, 1, 0.32, 1)";
    icon.style.transform = "rotate(0deg)";
  };

  /** Dots fly the opposite way to the pull. */
  const burst = (pullX: number, pullY: number) => {
    if (reducedMotion()) return;
    const base = Math.atan2(-pullY, -pullX);
    dotRefs.current.forEach((dot, i) => {
      if (!dot?.animate) return;
      const lead = i === 0;
      const angle = base + (lead ? 0 : ((Math.random() + Math.random() - 1) * SPREAD) / 2);
      const reach = wellRadius + FLIGHT * (lead ? 1 : 0.3 + Math.random());
      const scale = lead ? 1 : 0.3 + Math.random() * 0.6;
      const at = (radius: number, grow: number) =>
        `translate(${Math.cos(angle) * radius}px, ${Math.sin(angle) * radius}px) scale(${grow})`;
      dot.animate(
        [
          { transform: at(wellRadius, scale), opacity: 1 },
          { opacity: 1, offset: 0.55 },
          { transform: at(reach, scale * 0.4), opacity: 0 },
        ],
        {
          duration: lead ? 320 : 220 + Math.random() * 300,
          easing: "cubic-bezier(0.23, 1, 0.32, 1)",
        },
      );
    });
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (disabled || grip.current || event.button !== 0) return;
    cancelAnimationFrame(frame.current);
    grip.current = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
    };
    dragged.current = false;
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const held = grip.current;
    if (!held || held.id !== event.pointerId) return;
    const dx = event.clientX - held.startX;
    const dy = event.clientY - held.startY;
    const raw = Math.hypot(dx, dy);
    if (!held.moved) {
      if (raw <= (event.pointerType === "touch" ? DRAG_SLOP.touch : DRAG_SLOP.mouse)) return;
      held.moved = true;
    }
    // The further you pull, the stiffer it gets: it only ever approaches maxPull.
    const distance = (maxPull * raw) / (maxPull + raw);
    const x = (distance * dx) / raw;
    const y = (distance * dy) / raw;
    paint(x, y);
    aimIcon(x, y);
    if (buttonRef.current) {
      buttonRef.current.dataset.armed = String(distance >= armAt);
    }
  };

  const release = (pointerId: number, cancelled: boolean) => {
    const held = grip.current;
    if (!held || held.id !== pointerId) return;
    grip.current = null;
    // Without a drag this is an ordinary click, which submits the form by itself.
    if (!held.moved) return;
    dragged.current = true;
    // Some browsers fire no click after a drag; do not swallow the next real one.
    window.setTimeout(() => {
      dragged.current = false;
    }, 0);
    const { x, y } = position.current;
    const button = buttonRef.current;
    if (button) button.dataset.armed = "false";
    if (!cancelled && Math.hypot(x, y) >= armAt) {
      burst(x, y);
      button?.form?.requestSubmit();
    }
    relaxIcon();
    springHome();
  };

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  return (
    <span
      className="relative inline-block h-(--sling-size) w-(--sling-size)"
      style={{ "--sling-size": `${size}px` } as CSSProperties}
    >
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-1/2 overflow-visible"
        style={{ width: half * 2, height: half * 2, marginLeft: -half, marginTop: -half }}
        viewBox={`${-half} ${-half} ${half * 2} ${half * 2}`}
      >
        <g ref={bandsRef} style={{ opacity: 0 }}>
          <path
            ref={bandRef}
            fill="none"
            stroke={bandColor}
            strokeWidth={STROKE}
            strokeLinecap="round"
          />
          <path
            ref={hotRef}
            fill="none"
            stroke={accentColor}
            strokeWidth={STROKE}
            strokeLinecap="round"
          />
        </g>
        <circle r={wellRadius} fill={wellColor} />
        <circle
          ref={arcRef}
          r={wellRadius}
          fill="none"
          stroke={accentColor}
          strokeWidth={STROKE}
          pathLength={1}
          strokeDasharray="0 1"
          style={{ opacity: 0 }}
        />
      </svg>
      {Array.from({ length: DOTS }, (_, i) => (
        <span
          key={i}
          aria-hidden="true"
          ref={(element) => {
            dotRefs.current[i] = element;
          }}
          className="pointer-events-none absolute top-1/2 left-1/2 -mt-[5px] -ml-[5px] size-2.5 rounded-full opacity-0"
          style={{ background: accentColor }}
        />
      ))}
      <span ref={carrierRef} className="absolute inset-0">
        <button
          ref={buttonRef}
          type="submit"
          aria-label={ariaLabel}
          aria-describedby={hintId}
          aria-disabled={disabled || undefined}
          className="group relative block size-full cursor-grab touch-none rounded-full select-none after:absolute after:-inset-1.5 after:rounded-full focus-visible:outline-2 focus-visible:outline-offset-[10px] focus-visible:outline-ink focus-visible:outline-solid active:cursor-grabbing aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(event) => release(event.pointerId, false)}
          onPointerCancel={(event) => release(event.pointerId, true)}
          onLostPointerCapture={(event) => release(event.pointerId, true)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && grip.current) release(grip.current.id, true);
          }}
          onClick={(event) => {
            if (disabled || dragged.current) event.preventDefault();
            dragged.current = false;
          }}
        >
          <span
            className="flex size-full items-center justify-center rounded-full transition-transform duration-150 group-hover:scale-[1.03] group-active:scale-[0.97] group-data-[armed=true]:scale-[1.06] motion-reduce:transform-none motion-reduce:transition-none"
            style={{ background: padColor, color: iconColor }}
          >
            <span ref={iconRef} className="inline-flex will-change-transform">
              {children}
            </span>
          </span>
        </button>
      </span>
      <span id={hintId} className="sr-only">
        {hint}
      </span>
    </span>
  );
};

export default SlingButton;
