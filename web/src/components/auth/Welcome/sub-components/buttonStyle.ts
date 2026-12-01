import type { SpecularButtonProps } from "@/common/ui/SpecularButton";

// One look for every button on the welcome page (docs/design/THEME.md): React Bits Specular
// Button on a solid navy body with a gold light along its rim. White text and icons.
export const NAVY_SPECULAR = {
  tint: "#020d65",
  tintOpacity: 1,
  textColor: "#ffffff",
  lineColor: "#e4b550",
  baseColor: "#4a5290",
  intensity: 1.2,
  idleIntensity: 0.65,
  shineSize: 14,
  thickness: 1.6,
  radius: 999,
  autoAnimate: false,
} satisfies SpecularButtonProps;

/** The component's own focus outline is the text colour (white), which a white page would hide. */
export const BUTTON_BASE = {
  height: 48,
  padding: 0,
  fontSize: "0.875rem",
  boxShadow: "none",
  outlineColor: "var(--color-ink)",
} as const;
