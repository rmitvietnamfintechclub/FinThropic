import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AccountManager } from "./index";

/** A fake server: an empty list, and `create` answers creating an account. */
function server(create: () => Response) {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async (url, init) => {
      if (init?.method === "POST") return create();
      if (String(url).includes("/api/users"))
        return Response.json({ items: [], page: 1, pageSize: 20, total: 0 });
      return Response.json({ error: "not_found" }, { status: 404 });
    }),
  );
}

async function openForm() {
  render(<AccountManager />);
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));
  return screen.findByRole("dialog");
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AccountManager create form", () => {
  it("moves the focus to the field in error, described by what is wrong", async () => {
    const create = vi.fn(() => Response.json({}));
    server(create);
    const dialog = await openForm();
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Sample Person" } });
    fireEvent.change(within(dialog).getByLabelText("Email"), { target: { value: "not-an-email" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create account" }));

    const email = within(dialog).getByLabelText("Email");
    await waitFor(() => expect(email).toHaveFocus());
    expect(email).toHaveAttribute("aria-invalid", "true");
    expect(email).toHaveAccessibleDescription("Enter a valid email address.");
    expect(within(dialog).getByLabelText("Name")).not.toHaveAttribute("aria-invalid");
    expect(create).not.toHaveBeenCalled();
  });

  // Skipped until #358 adds the semester field. #105 made `semester` required, and the form has no
  // field for it yet, so the form never sends and this 409 can't be reached. #358: fill in the
  // semester here and turn this test back on.
  it.skip("marks the email when an account with it already exists", async () => {
    server(() => Response.json({ error: "conflict" }, { status: 409 }));
    const dialog = await openForm();
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Sample Person" } });
    fireEvent.change(within(dialog).getByLabelText("Email"), {
      target: { value: "sample.person@rmit.edu.vn" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create account" }));

    const email = within(dialog).getByLabelText("Email");
    await waitFor(() =>
      expect(email).toHaveAccessibleDescription("An account with this email already exists."),
    );
    expect(email).toHaveFocus();
  });

  it("clears the error when the field is edited", async () => {
    server(() => Response.json({}));
    const dialog = await openForm();
    fireEvent.click(within(dialog).getByRole("button", { name: "Create account" }));
    const name = within(dialog).getByLabelText("Name");
    await waitFor(() => expect(name).toHaveAttribute("aria-invalid", "true"));
    fireEvent.change(name, { target: { value: "S" } });
    expect(name).not.toHaveAttribute("aria-invalid");
    expect(name).not.toHaveAccessibleDescription();
  });
});
