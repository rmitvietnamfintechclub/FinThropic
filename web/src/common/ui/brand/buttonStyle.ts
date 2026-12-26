import type { SpecularButtonProps } from "@/common/ui/SpecularButton";

// One look for the buttons of the guest pages (docs/design/THEME.md): React Bits Specular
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

/** For dark ground: gold with ink text and a white light. */
export const GOLD_SPECULAR = {
  ...NAVY_SPECULAR,
  tint: "#e4b550",
  textColor: "#171717",
  lineColor: "#ffffff",
  baseColor: "#e4b550",
} satisfies SpecularButtonProps;

/** The secondary button: white with ink text, and a grey edge that stays visible on white. */
export const PLAIN_SPECULAR = {
  ...NAVY_SPECULAR,
  tint: "#ffffff",
  textColor: "#171717",
  baseColor: "#737373",
} satisfies SpecularButtonProps;

/** The component's own focus outline is the text colour (white), which a white page would hide. */
export const BUTTON_BASE = {
  height: "3rem",
  padding: 0,
  fontSize: "0.875rem",
  boxShadow: "none",
  outlineColor: "var(--color-ink)",
} as const;
