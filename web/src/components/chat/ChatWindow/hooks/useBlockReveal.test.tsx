import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reveal, useBlockReveal } from "./useBlockReveal.hook";

// A list straight after a paragraph continues it, so the second block is a paragraph too.
const BLOCKS = [
  "First paragraph.\n\n",
  "Second paragraph.\n\n",
  "```ts\nconst a = 1;\n```\n\n",
  "Last.",
];
const TEXT = BLOCKS.join("");

beforeEach(() => {
  reveal.instant = false;
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});
afterEach(() => {
  reveal.instant = true;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useBlockReveal", () => {
  it("shows the first block at once, then one block at a time, then stops", () => {
    const { result } = renderHook(() => useBlockReveal(TEXT, 0, true));
    expect(result.current.shown).toBe(BLOCKS[0]);
    expect(result.current.typing).toBe(true);
    act(() => void vi.advanceTimersByTime(250));
    expect(result.current.shown).toBe(BLOCKS[0] + BLOCKS[1]);
    act(() => void vi.advanceTimersByTime(3000));
    expect(result.current.shown).toBe(TEXT);
    expect(result.current.typing).toBe(false);
  });

  it("shows a saved answer whole at once", () => {
    const { result } = renderHook(() => useBlockReveal(TEXT, 0, false));
    expect(result.current.shown).toBe(TEXT);
    expect(result.current.typing).toBe(false);
  });

  it("does not reveal again the blocks a stream already showed", () => {
    const { result } = renderHook(() => useBlockReveal(TEXT, BLOCKS[0].length + 3, true));
    expect(result.current.shown).toBe(BLOCKS[0] + BLOCKS[1]);
  });

  it("shows everything at once with reduced motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const { result } = renderHook(() => useBlockReveal(TEXT, 0, true));
    expect(result.current.shown).toBe(TEXT);
  });
});
