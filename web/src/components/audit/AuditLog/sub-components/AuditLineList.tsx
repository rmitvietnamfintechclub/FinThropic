"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { formatDate } from "@/common/ui/data/format";
import type { AuditEventDto } from "@/contracts/audit.dto";
import { ActionTag, RoleTag, roleOf } from "./AuditTags";

// Adapted from React Bits "Line Sidebar" (MIT + Commons Clause, Copyright (c) 2026 David Haz; see
// THIRD_PARTY_NOTICES.md): a marker line before each item and an index in mono type, and the
// items near the pointer glide to the right while their line grows. Changes: the items are audit
// events grouped by day, the index is the time, the colours are theme tokens (ink, red for
// removals) instead of purple, each event is a card with a shadow, there is no click selection
// (the rows are read only), and with reduced motion the effect follows the pointer without easing.

/** Removing something has a red line, and its action says so in words as well. */
const DESTRUCTIVE = new Set(["delete document", "deactivate"]);

const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

/** How far from the pointer an item still reacts, in px. */
const RADIUS = 90;
/** The time the glide takes to catch up with the pointer, in ms. */
const SMOOTHING_MS = 110;
const smooth = (p: number) => p * p * (3 - 2 * p);

/** Newest first, as the list comes: the events of one day follow each other. */
function byDay(events: AuditEventDto[]) {
  const days: { day: string; events: AuditEventDto[] }[] = [];
  for (const event of events) {
    const day = formatDate(event.time);
    const last = days[days.length - 1];
    if (last?.day === day) last.events.push(event);
    else days.push({ day, events: [event] });
  }
  return days;
}

/** Files shown before "Show all" when an event covers several. */
const SHOWN_TARGETS = 3;

/**
 * What the event was done to. One thing is a box; several (a batch upload) are the count, the first
 * few, and a button to see them all.
 */
function Targets({ event }: { event: AuditEventDto }) {
  const [all, setAll] = useState(false);
  const list = useId();
  const targets = event.targets;
  const box =
    "rounded-md bg-neutral-100 px-2 py-1 font-mono text-[0.8125rem] [overflow-wrap:anywhere]";
  if (!targets || targets.length < 2) {
    return event.target ? <p className={box}>{event.target}</p> : null;
  }
  const hidden = targets.length - SHOWN_TARGETS;
  return (
    <div className="flex w-full min-w-0 flex-col items-start gap-1.5">
      <p className="text-sm font-medium">{event.target}</p>
      <ul
        id={list}
        aria-label={`${targets.length} files`}
        className={`flex w-full flex-col gap-1 ${all ? "max-h-60 overflow-y-auto" : ""}`}
      >
        {(all ? targets : targets.slice(0, SHOWN_TARGETS)).map((target, index) => (
          <li key={`${target}-${index}`} className={`${box} w-fit max-w-full`}>
            {target}
          </li>
        ))}
      </ul>
      {hidden > 0 ? (
        <button
          type="button"
          aria-expanded={all}
          aria-controls={list}
          onClick={() => setAll((open) => !open)}
          className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full px-2 text-sm font-medium text-ink-muted outline-none hover:bg-neutral-100 hover:text-ink focus-visible:ring-2 focus-visible:ring-ink"
        >
          <ChevronDown
            aria-hidden
            className={`size-4 transition-transform motion-reduce:transition-none ${all ? "rotate-180" : ""}`}
          />
          {all ? "Show fewer" : `Show all ${targets.length} (${hidden} more)`}
        </button>
      ) : null}
    </div>
  );
}

/** One day's events. */
function DayList({ events, labelledBy }: { events: AuditEventDto[]; labelledBy: string }) {
  const list = useRef<HTMLOListElement>(null);
  const rows = useRef<(HTMLLIElement | null)[]>([]);
  const targets = useRef<number[]>([]);
  const start = useRef<() => void>(() => {});

  // One animation loop eases every row's --effect (0 to 1) toward its target, so the shift, the
  // line and the colour move together. It stops when every row has settled.
  useEffect(() => {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const current: number[] = [];
    let frame: number | null = null;
    let last = 0;
    const run = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      const k = reduced ? 1 : 1 - Math.exp(-dt / (SMOOTHING_MS / 1000));
      let moving = false;
      rows.current.forEach((row, index) => {
        if (!row) return;
        const target = targets.current[index] ?? 0;
        const value = current[index] ?? 0;
        const next = value + (target - value) * k;
        const settled = Math.abs(target - next) < 0.0015;
        current[index] = settled ? target : next;
        row.style.setProperty("--effect", current[index].toFixed(4));
        if (!settled) moving = true;
      });
      frame = moving ? requestAnimationFrame(run) : null;
    };
    start.current = () => {
      if (frame !== null) return;
      last = performance.now();
      frame = requestAnimationFrame(run);
    };
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, []);

  function onPointerMove(event: PointerEvent<HTMLOListElement>) {
    // A finger scrolling the page is not a pointer to follow.
    if (event.pointerType === "touch" || !list.current) return;
    const y = event.clientY - list.current.getBoundingClientRect().top;
    rows.current.forEach((row, index) => {
      if (!row) return;
      const distance = Math.abs(y - (row.offsetTop + row.offsetHeight / 2));
      targets.current[index] = smooth(Math.max(0, 1 - distance / RADIUS));
    });
    start.current();
  }

  function onPointerLeave() {
    targets.current = targets.current.map(() => 0);
    start.current();
  }

  return (
    <ol
      ref={list}
      aria-labelledby={labelledBy}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      // The room on the left holds the lines.
      className="relative flex flex-col gap-3 py-1 pl-[var(--line)] [--line:1.75rem] [--shift:6px] sm:[--line:3rem] sm:[--shift:8px]"
    >
      {events.map((event, index) => {
        const destructive = DESTRUCTIVE.has(event.action);
        const role = roleOf(event);
        return (
          <li
            key={event.id}
            ref={(element) => {
              rows.current[index] = element;
            }}
            style={
              {
                "--accent": destructive ? "var(--color-danger)" : "var(--color-ink)",
                "--rest": "var(--color-neutral-500)",
              } as CSSProperties
            }
            // Each event is a card with a shadow that deepens as the pointer comes near.
            className="relative rounded-xl border border-neutral-200 bg-surface px-4 py-3 [box-shadow:0_calc(1px+var(--effect,0)*5px)_calc(4px+var(--effect,0)*10px)_-2px_rgb(0_0_0/calc(0.1+var(--effect,0)*0.1))]"
          >
            <span
              aria-hidden
              className="absolute top-[1.5rem] left-[calc(-1*var(--line))] h-px w-[var(--line)] origin-left [background-color:color-mix(in_srgb,var(--accent)_calc(var(--effect,0)*100%),var(--rest))] [transform:scaleX(calc(0.6+var(--effect,0)*0.4))]"
            />
            <div className="grid grid-cols-[3.25rem_1fr] items-baseline [transform:translateX(calc(var(--effect,0)*var(--shift)))]">
              <time
                dateTime={event.time}
                className="font-mono text-[0.8125rem] text-ink-muted [opacity:calc(0.7+var(--effect,0)*0.3)]"
              >
                {time.format(new Date(event.time))}
              </time>
              <div className="flex min-w-0 flex-col items-start gap-2">
                <div className="flex w-full flex-wrap items-center justify-between gap-2">
                  <ActionTag action={event.action} />
                  {role ? <RoleTag role={role} /> : null}
                </div>
                <p className="text-sm">
                  <span className="text-ink-muted">By</span> {event.actor ?? "System"}
                </p>
                <Targets event={event} />
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The audit events in the style of React Bits' Line Sidebar: a heading for each day, and under it
 * every event on a line, with its time, its action, who did it and to what. Read only.
 */
export function AuditLineList({ events }: { events: AuditEventDto[] }) {
  const base = useId();
  return (
    <div className="flex flex-col gap-6">
      {byDay(events).map(({ day, events: dayEvents }, index) => (
        <section key={day}>
          <h2 id={`${base}-${index}`} className="mb-1 text-sm font-semibold text-ink-muted">
            {day}
          </h2>
          <DayList events={dayEvents} labelledBy={`${base}-${index}`} />
        </section>
      ))}
    </div>
  );
}
