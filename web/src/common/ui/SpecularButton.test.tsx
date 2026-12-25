import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import SpecularButton from "./SpecularButton";

afterEach(cleanup);

describe("SpecularButton", () => {
  it("places the light in pixels, so a larger browser font does not shift it", () => {
    const { container } = render(<SpecularButton href="/sign-in">Sign in</SpecularButton>);
    const canvas = container.querySelector("canvas");
    expect(canvas?.style.top).toBe("-24px");
    expect(canvas?.style.left).toBe("-24px");
    expect(canvas?.className).not.toMatch(/inset-/);
  });
});
