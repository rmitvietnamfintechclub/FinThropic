"use client";

import { SlidersHorizontal } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { SECONDARY_BUTTON } from "./styles";

/**
 * The search and the filters above a list. On a phone only the search shows, with a button that
 * opens the rest, so the results start near the top. The button says how many filters are set.
 */
export function Filters({
  search,
  active,
  columns,
  children,
}: {
  search: ReactNode;
  /** How many of the filters under the button are set. */
  active: number;
  /** The grid from 640 px up, such as "sm:grid-cols-3". */
  columns: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={`grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3 ${columns}`}>
      {search}
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className={`${SECONDARY_BUTTON} sm:hidden`}
      >
        <SlidersHorizontal aria-hidden className="size-4" />
        {active > 0 ? `Filters (${active})` : "Filters"}
      </button>
      <div id={id} className={`max-sm:*:col-span-2 ${open ? "contents" : "hidden sm:contents"}`}>
        {children}
      </div>
    </div>
  );
}
