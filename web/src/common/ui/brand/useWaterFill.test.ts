import { describe, expect, it } from "vitest";
import { waterShape } from "./useWaterFill";

/** The y values (in %) of the surface points of a polygon. */
const surface = (shape: string) =>
  shape
    .slice("polygon(".length, -1)
    .split(", ")
    .slice(0, -2)
    .map((point) => parseFloat(point.split(" ")[1]));
const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

describe("waterShape", () => {
  it("shows nothing when empty and everything when full", () => {
    expect(waterShape(0, 1, 2)).toBe("inset(100% 0 0 0)");
    expect(waterShape(1, 1, 2)).toBe("inset(0 0 0 0)");
  });

  it("rises from the bottom: a higher level has a surface nearer the top", () => {
    expect(average(surface(waterShape(0.75, 0, 0)))).toBeLessThan(
      average(surface(waterShape(0.25, 0, 0))),
    );
    expect(average(surface(waterShape(0.5, 0, 0)))).toBeCloseTo(50);
  });

  it("waves: the surface is uneven and moves with time", () => {
    const first = surface(waterShape(0.5, 0, 2));
    expect(Math.max(...first) - Math.min(...first)).toBeGreaterThan(1);
    expect(surface(waterShape(0.5, 0.4, 2))).not.toEqual(first);
  });
});
