import { describe, expect, it } from "vitest";
import { waitMessage } from "./waitMessage";

describe("waitMessage", () => {
  it.each([
    [undefined, "Too many attempts. Try again in a few minutes."],
    [1, "Too many attempts. Try again in 1 minute."],
    [60, "Too many attempts. Try again in 1 minute."],
    [61, "Too many attempts. Try again in 2 minutes."],
    [900, "Too many attempts. Try again in 15 minutes."],
  ])("for %s seconds, rounds up and never says less than the wait", (seconds, message) => {
    expect(waitMessage("Too many attempts.", seconds)).toBe(message);
  });
});
