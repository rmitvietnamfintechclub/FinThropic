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

const EMAIL_RULE = "Use an @rmit.edu.vn address.";
const SEMESTER_RULE = "Enter a semester like 2026C.";

/** What the form shows on screen under a field, apart from the words read to screen readers. */
const shownUnder = (input: HTMLElement) =>
  input.parentElement?.parentElement?.querySelector("p[aria-hidden]")?.textContent;

function fill(dialog: HTMLElement, values: Record<string, string>) {
  for (const [label, value] of Object.entries(values)) {
    fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
  }
}

const submit = (dialog: HTMLElement) =>
  fireEvent.click(within(dialog).getByRole("button", { name: "Create account" }));

const SAMPLE = { Name: "Sample Person", Email: "sample.person@rmit.edu.vn", Semester: "2026C" };

async function openForm() {
  render(<AccountManager />);
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));
  return screen.findByRole("dialog");
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AccountManager table", () => {
  it("shows each account's semester, and says when there is none", async () => {
    const row = (n: number, semester: string | null) => ({
      id: `00000000-0000-4000-8000-00000000000${n}`,
      name: `Sample ${n}`,
      email: `sample${n}@rmit.edu.vn`,
      role: "member",
      status: "active",
      semester,
      lastSignInAt: null,
      createdAt: "2026-12-01T00:00:00Z",
    });
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (url) =>
        String(url).includes("/api/users")
          ? Response.json({
              items: [row(1, "2026C"), row(2, null)],
              page: 1,
              pageSize: 20,
              total: 2,
            })
          : Response.json({ error: "not_found" }, { status: 404 }),
      ),
    );
    render(<AccountManager />);

    const table = await screen.findByRole("table", { name: "Accounts" });
    const [, first, second] = within(table).getAllByRole("row");
    expect(first).toHaveTextContent("2026C");
    expect(second).toHaveTextContent("No semester");
  });
});

describe("AccountManager status", () => {
  it("says Invited until the first sign-in", async () => {
    const row = (n: number, status: string, lastSignInAt: string | null) => ({
      id: `00000000-0000-4000-8000-00000000000${n}`,
      name: `Sample ${n}`,
      email: `sample${n}@rmit.edu.vn`,
      role: "member",
      status,
      semester: "2026C",
      lastSignInAt,
      createdAt: "2026-12-01T00:00:00Z",
    });
    const signedIn = "2026-12-02T00:00:00Z";
    const items = [row(1, "active", null), row(2, "active", signedIn), row(3, "deactivated", null)];
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (url) =>
        String(url).includes("/api/users")
          ? Response.json({ items, page: 1, pageSize: 20, total: 3 })
          : Response.json({ error: "not_found" }, { status: 404 }),
      ),
    );
    render(<AccountManager />);

    const table = await screen.findByRole("table", { name: "Accounts" });
    const [, ...rows] = within(table).getAllByRole("row");
    ["Invited", "Active", "Deactivated"].forEach((word, index) =>
      expect(within(rows[index]).getByText(word)).toBeInTheDocument(),
    );
  });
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
    expect(email).toHaveAccessibleDescription(EMAIL_RULE);
    expect(shownUnder(email)).toBe(EMAIL_RULE);
    expect(within(dialog).getByLabelText("Name")).not.toHaveAttribute("aria-invalid");
    expect(create).not.toHaveBeenCalled();
  });

  it("puts a missing semester under its own field, not under the name", async () => {
    const create = vi.fn(() => Response.json({}));
    server(create);
    const dialog = await openForm();
    fill(dialog, { ...SAMPLE, Semester: "" });
    submit(dialog);

    const semester = within(dialog).getByLabelText("Semester");
    await waitFor(() => expect(semester).toHaveFocus());
    expect(semester).toHaveAttribute("aria-invalid", "true");
    expect(semester).toHaveAccessibleDescription(new RegExp(SEMESTER_RULE));
    expect(shownUnder(semester)).toBe(SEMESTER_RULE);
    expect(within(dialog).getByLabelText("Name")).not.toHaveAttribute("aria-invalid");
    expect(create).not.toHaveBeenCalled();
  });

  it("shows every error under its own field and focuses the first", async () => {
    server(() => Response.json({}));
    const dialog = await openForm();
    fill(dialog, { Email: "sample.person@example.com", Semester: "2026D" });
    submit(dialog);

    const name = within(dialog).getByLabelText("Name");
    await waitFor(() => expect(name).toHaveFocus());
    expect(shownUnder(name)).toBe("Enter a name.");
    expect(shownUnder(within(dialog).getByLabelText("Email"))).toBe(EMAIL_RULE);
    expect(shownUnder(within(dialog).getByLabelText("Semester"))).toBe(SEMESTER_RULE);
    expect(within(dialog).getByLabelText("Role")).not.toHaveAttribute("aria-invalid");
  });

  it("sends a lowercase semester as the contract reads it", async () => {
    const create = vi.fn(() =>
      Response.json(
        {
          id: "00000000-0000-4000-8000-000000000001",
          name: "Sample Person",
          email: "sample.person@rmit.edu.vn",
          role: "member",
          status: "active",
          semester: "2026C",
          lastSignInAt: null,
          createdAt: "2026-12-01T00:00:00Z",
        },
        { status: 201 },
      ),
    );
    server(create);
    const dialog = await openForm();
    fill(dialog, { ...SAMPLE, Semester: "2026c" });
    submit(dialog);

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const post = vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === "POST");
    expect(JSON.parse(String(post?.[1]?.body))).toMatchObject({ semester: "2026C" });
  });

  it("marks the email when an account with it already exists", async () => {
    server(() => Response.json({ error: "conflict" }, { status: 409 }));
    const dialog = await openForm();
    fill(dialog, SAMPLE);
    submit(dialog);

    const email = within(dialog).getByLabelText("Email");
    await waitFor(() =>
      expect(email).toHaveAccessibleDescription("An account with this email already exists."),
    );
    expect(shownUnder(email)).toBe("An account with this email already exists.");
    // The focus moves in an effect after the error renders, so wait for it too.
    await waitFor(() => expect(email).toHaveFocus());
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
    expect(shownUnder(name)).toBeUndefined();
  });
});
