"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

// State and event handlers of the admin shell. No JSX.

export function useAdminShell() {
  const pathname = usePathname() ?? "";
  /** The sidebar from 1024 px. */
  const [closed, setClosed] = useState(false);
  /** The page the drawer was opened on; moving to another page closes it by itself. */
  const [drawerOn, setDrawerOn] = useState<string | null>(null);
  const openRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);

  // The pressed button disappears, so focus moves to the one that undoes it.
  useEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    (closed ? openRef : closeRef).current?.querySelector("button")?.focus();
  }, [closed]);

  return {
    pathname,
    closed,
    toggle() {
      pressed.current = true;
      setClosed((value) => !value);
    },
    drawerOpen: drawerOn === pathname,
    setDrawerOpen: (open: boolean) => setDrawerOn(open ? pathname : null),
    openRef,
    closeRef,
  };
}
