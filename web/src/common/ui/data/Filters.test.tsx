import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { Filters } from "./Filters";

it("keeps the filters closed on a phone until asked, and says how many are set", () => {
  const view = (active: number) => (
    <Filters search={<input aria-label="Search" />} active={active} columns="sm:grid-cols-2">
      <input aria-label="Status" />
    </Filters>
  );
  const { rerender } = render(view(0));
  const button = screen.getByRole("button", { name: "Filters" });
  const panel = document.getElementById(button.getAttribute("aria-controls")!)!;
  expect(panel).toContainElement(screen.getByLabelText("Status"));
  expect(button).toHaveAttribute("aria-expanded", "false");
  expect(panel).toHaveClass("hidden", "sm:contents");

  fireEvent.click(button);
  expect(button).toHaveAttribute("aria-expanded", "true");
  expect(panel).not.toHaveClass("hidden");

  rerender(view(2));
  expect(screen.getByRole("button", { name: "Filters (2)" })).toBe(button);
});
