"use client";

// Adapted from React Bits SwipeToast (https://reactbits.dev/r/SwipeToast-TS-TW.json), 2026-12-01.
// Copyright (c) 2026 David Haz. MIT + Commons Clause: see THIRD_PARTY_NOTICES.md.
//
// Kept from the original: the dark card that slides in, swipe or flick towards the near edge to
// dismiss with resistance the other way, the burning "fuse" line, pause on hover, focus and a hidden tab, Escape and
// the close button. Changed: written without the `motion` and icon packages and without lint
// overrides; the time is a plain timer; tones and our theme colours; the live region lives in
// Toaster.

import { CircleAlert, CircleCheck, Info, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import { toast, type ToastItem } from "./toastStore";

/** A drag at least this long towards the near edge of the screen, or a quick flick, dismisses. */
const SWIPE_PX = 40;
const FLICK_PX_PER_MS = 0.11;
/** Below this width the toasts sit at the top (Toaster.tsx), so they leave upwards. */
const PHONE = "(max-width: 639px)";

const TONES = {
  error: { Icon: CircleAlert, colour: "#fca5a5" },
  info: { Icon: Info, colour: "#e4b550" },
  success: { Icon: CircleCheck, colour: "#86efac" },
};

export function SwipeToast({ item }: { item: ToastItem }) {
  const { id, duration, leaving } = item;
  const dismissible = item.dismissible !== false;
  const pausable = item.pausable !== false;
  const { Icon, colour } = TONES[item.tone];

  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [dragging, setDragging] = useState(false);
  const paused = dragging || (pausable && (hovered || focused || hidden));

  const cardRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    id: number;
    /** 1: the toast leaves downwards; -1: upwards. */
    away: 1 | -1;
    startY: number;
    y: number;
    time: number;
    speed: number;
  }>(null);
  // Time still to run. The parent keys this component by version, so it starts fresh each show.
  const remaining = useRef(duration);

  useEffect(() => {
    if (duration <= 0 || paused || leaving) return;
    const started = Date.now();
    const timer = window.setTimeout(() => toast.dismiss(id), remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (Date.now() - started));
    };
  }, [duration, id, leaving, paused]);

  useEffect(() => {
    const onVisibility = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const move = (y: number, animate: boolean) => {
    const card = cardRef.current;
    if (!card) return;
    card.style.transition = animate ? "transform 360ms cubic-bezier(0.23, 1, 0.32, 1)" : "none";
    card.style.transform = `translateY(${y}px)`;
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dismissible || event.button !== 0 || (event.target as Element).closest("button")) return;
    drag.current = {
      id: event.pointerId,
      away: window.matchMedia?.(PHONE).matches ? -1 : 1,
      startY: event.clientY,
      y: 0,
      time: event.timeStamp,
      speed: 0,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setDragging(true);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const held = drag.current;
    if (!held || held.id !== event.pointerId) return;
    // Counted towards the edge the toast leaves by.
    const raw = (event.clientY - held.startY) * held.away;
    // Pulling the other way meets resistance: it can never move far that way.
    const y = raw >= 0 ? raw : (raw * 24 * 0.55) / (24 + 0.55 * Math.abs(raw));
    held.speed = (y - held.y) / Math.max(1, event.timeStamp - held.time);
    held.y = y;
    held.time = event.timeStamp;
    move(y * held.away, false);
  };

  const onPointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    const held = drag.current;
    if (!held || held.id !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
    const flicked = held.speed > FLICK_PX_PER_MS;
    if (held.y > 0 && (flicked || held.y >= SWIPE_PX)) {
      move((held.y + (cardRef.current?.offsetHeight ?? 80)) * held.away, true);
      toast.dismiss(id);
    } else {
      move(0, true);
    }
  };

  return (
    <div className="toast-slot pointer-events-auto" data-leaving={leaving}>
      <div
        ref={cardRef}
        tabIndex={0}
        className={`relative flex items-start gap-3 overflow-hidden rounded-xl bg-[#171717] p-4 text-sm text-white dark:bg-[#333333] dark:ring-1 dark:ring-[#6b6b6b] shadow-[0_1px_2px_rgba(0,0,0,0.05),0_4px_12px_rgba(0,0,0,0.18)] select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink focus-visible:outline-solid ${dismissible ? "cursor-grab touch-none active:cursor-grabbing" : ""}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onPointerEnter={(event) => event.pointerType === "mouse" && setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        onFocus={() => setFocused(true)}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && dismissible) {
            event.stopPropagation();
            toast.dismiss(id);
          }
        }}
      >
        <Icon aria-hidden className="mt-0.5 size-[18px] shrink-0" style={{ color: colour }} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="leading-normal font-medium">{item.title}</span>
          {item.lines?.map((line) => (
            <span key={line} className="leading-snug text-white/75">
              {line}
            </span>
          ))}
        </span>
        {dismissible && (
          <button
            type="button"
            aria-label="Close"
            onClick={() => toast.dismiss(id)}
            className="relative grid size-6 shrink-0 place-items-center rounded-md before:absolute before:-inset-2.5 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white focus-visible:outline-solid"
          >
            <X aria-hidden className="size-3.5" />
          </button>
        )}
        {duration > 0 && (
          <span
            aria-hidden="true"
            className="toast-fuse"
            style={
              {
                animationDuration: `${duration}ms`,
                animationPlayState: paused || leaving ? "paused" : "running",
              } as CSSProperties
            }
          />
        )}
      </div>
    </div>
  );
}
