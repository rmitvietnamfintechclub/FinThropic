import { afterEach, describe, expect, it, vi } from "vitest";
import { createSharpness } from "./useMoltenMark.hook";

const draw = (sharpness: (gap: number) => number, gap: number, frames: number) => {
  let scale = 0;
  for (let i = 0; i < frames; i++) scale = sharpness(gap);
  return scale;
};

describe("createSharpness", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("gives a slow graphics card fewer pixels, but never a blurred mark", () => {
    vi.stubGlobal("devicePixelRatio", 2);
    const sharpness = createSharpness({ sharpest: 2, coarsest: 1.25 });
    expect(draw(sharpness, 16, 60)).toBe(2);
    expect(draw(sharpness, 40, 500)).toBe(1.25);
  });

  it("does not count a stall elsewhere on the page", () => {
    vi.stubGlobal("devicePixelRatio", 2);
    expect(draw(createSharpness({ sharpest: 2, coarsest: 1.25 }), 900, 100)).toBe(2);
  });
});
