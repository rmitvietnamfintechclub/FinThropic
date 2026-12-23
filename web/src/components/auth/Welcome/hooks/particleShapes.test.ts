import { describe, expect, it } from "vitest";
import { morphAt } from "./particleShapes";

describe("morphAt", () => {
  it("holds each picture still around its own screen", () => {
    expect(morphAt(0.1, 5)).toEqual({ from: 0, mix: 0 });
    expect(morphAt(0.9, 5)).toEqual({ from: 0, mix: 1 });
    expect(morphAt(2.5, 5)).toEqual({ from: 2, mix: 0.5 });
  });

  it("stays on the first and last picture past both ends", () => {
    expect(morphAt(-3, 5)).toEqual({ from: 0, mix: 0 });
    expect(morphAt(9, 5)).toEqual({ from: 3, mix: 1 });
  });
});
