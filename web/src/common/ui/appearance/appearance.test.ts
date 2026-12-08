import { describe, expect, it } from "vitest";
import {
  DEFAULT_APPEARANCE,
  applyAppearance,
  clearAppearance,
  parseAppearance,
} from "./appearanceStore";

describe("appearance", () => {
  it.each([null, "not json", "null", '{"mode":"neon"}'])(
    "falls back to the default for %s",
    (raw) => {
      expect(parseAppearance(raw)).toEqual(DEFAULT_APPEARANCE);
    },
  );

  it("follows the device only in system mode", () => {
    const root = document.createElement("html");
    const dark = () => root.classList.contains("dark");
    applyAppearance(root, { ...DEFAULT_APPEARANCE, mode: "system" }, true);
    expect(dark()).toBe(true);
    applyAppearance(root, DEFAULT_APPEARANCE, true);
    expect(dark()).toBe(false);
  });

  it("takes everything off again", () => {
    const root = document.createElement("html");
    applyAppearance(root, { ...DEFAULT_APPEARANCE, mode: "dark" }, false);
    clearAppearance(root);
    expect(root.className).toBe("");
    expect(root.getAttributeNames()).not.toContain("data-accent");
  });
});
