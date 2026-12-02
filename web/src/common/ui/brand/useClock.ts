"use client";

import { useSyncExternalStore } from "react";

/** "9:41am, 1 December 2026" in the visitor's own time zone. */
export function formatClock(date: Date): string {
  const hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, "0");
  const month = date.toLocaleString("en-GB", { month: "long" });
  const time = `${hours % 12 || 12}:${minutes}${hours < 12 ? "am" : "pm"}`;
  return `${time}, ${date.getDate()} ${month} ${date.getFullYear()}`;
}

function everySecond(onTick: () => void) {
  const timer = window.setInterval(onTick, 1000);
  return () => window.clearInterval(timer);
}

/** Empty on the server, so the prerendered page never shows a wrong time. */
export function useClock(): string {
  return useSyncExternalStore(
    everySecond,
    () => formatClock(new Date()),
    () => "",
  );
}
