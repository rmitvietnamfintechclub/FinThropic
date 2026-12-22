import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { WhileOpen } from "./WhileOpen";

it("follows its content while open, and keeps the last one while closing", () => {
  const show = (open: boolean, text: string) => <WhileOpen open={open}>{text}</WhileOpen>;
  const { container, rerender } = render(show(true, "Delete A"));
  rerender(show(true, "Delete B"));
  expect(container.textContent).toBe("Delete B");
  rerender(show(false, ""));
  expect(container.textContent).toBe("Delete B");
  rerender(show(true, "Delete C"));
  expect(container.textContent).toBe("Delete C");
});
