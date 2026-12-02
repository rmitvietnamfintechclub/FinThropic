import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Markdown } from "./Markdown";

afterEach(cleanup);

describe("Markdown ordered lists", () => {
  it("keeps the first number of each list, also across blank lines", () => {
    const { container } = render(<Markdown source={"1. one\n\n2. two\n\n3. three"} />);
    const starts = [...container.querySelectorAll("ol")].map((list) => list.getAttribute("start"));
    expect(starts).toEqual(["1", "2", "3"]);
  });
});
