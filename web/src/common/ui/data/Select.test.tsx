import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { SelectField } from "./Field";

const OPTIONS = [
  { value: "", label: "Any role" },
  { value: "member", label: "Member" },
];

it("is named by its label, shows the chosen option and goes back to the empty one", async () => {
  const picked = vi.fn();
  function Example() {
    const [value, setValue] = useState("");
    return (
      <SelectField
        label="Role"
        hint="Who may read"
        options={OPTIONS}
        value={value}
        onChange={(next) => {
          picked(next);
          setValue(next);
        }}
      />
    );
  }
  render(<Example />);
  const field = screen.getByRole("combobox", { name: "Role" });
  expect(field).toHaveTextContent("Any role");
  expect(field).toHaveAccessibleDescription("Who may read");

  const pick = async (name: string) => {
    fireEvent.click(field);
    const option = await screen.findByRole("option", { name });
    // The Content Security Policy of production blocks a <style> without the nonce.
    expect(document.querySelector("style")).toBeNull();
    fireEvent.pointerDown(option);
    fireEvent.click(option);
  };
  await pick("Member");
  expect(picked).toHaveBeenLastCalledWith("member");
  expect(field).toHaveTextContent("Member");
  await pick("Any role");
  expect(picked).toHaveBeenLastCalledWith("");
  expect(field).toHaveTextContent("Any role");
});
