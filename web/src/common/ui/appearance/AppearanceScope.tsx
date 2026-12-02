"use client";

import { useEffect } from "react";
import { appearanceStore, applyAppearance, clearAppearance } from "./appearanceStore";

/**
 * Put on a page that follows the person's chosen look. Leaving the page takes the look off again,
 * so the welcome and sign-in pages always keep the club colours.
 */
export function AppearanceScope() {
  useEffect(() => {
    const root = document.documentElement;
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => applyAppearance(root, appearanceStore.get(), dark.matches);
    apply();
    const unsubscribe = appearanceStore.subscribe(apply);
    // "System" follows the device as it changes.
    dark.addEventListener("change", apply);
    return () => {
      unsubscribe();
      dark.removeEventListener("change", apply);
      clearAppearance(root);
    };
  }, []);
  return null;
}
