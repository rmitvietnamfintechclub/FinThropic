import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { APPEARANCE_KEY, appearanceStore } from "@/common/ui/appearance/appearanceStore";
import { toast, toastList } from "@/common/ui/toast/toastStore";
import { ProfileMenu } from "./index";
import { useProfileStore } from "./profile.store";

const { loadPage, resizeAvatar } = vi.hoisted(() => ({
  loadPage: vi.fn(),
  resizeAvatar: vi.fn(async () => "data:image/jpeg;base64,AAAA"),
}));
// The test browser cannot draw pictures.
vi.mock("./resizeAvatar", () => ({ resizeAvatar }));
vi.mock("@/utils/loadPage", () => ({ loadPage }));

const ACCOUNT = { name: "Sample Person", email: "member@example.com", role: "member" };

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(() => {
  loadPage.mockClear();
  toast.reset();
  window.localStorage.clear();
  appearanceStore.reload();
  useProfileStore.setState({ account: null, status: "idle" });
  fetchMock = vi.fn<typeof fetch>(async (url, init) => {
    if (init?.method === "PATCH") return Response.json({ ...ACCOUNT, name: "New Name" });
    if (init?.method === "POST") return new Response(null, { status: 204 });
    return Response.json(ACCOUNT);
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function openMenu() {
  render(<ProfileMenu />);
  fireEvent.click(await screen.findByRole("button", { name: "Account menu for Sample Person" }));
}
async function openSettings() {
  await openMenu();
  fireEvent.click(await screen.findByRole("menuitem", { name: "Settings" }));
  await screen.findByRole("dialog", { name: "Settings" });
}

describe("ProfileMenu", () => {
  it("shows the initials, and a menu with Settings and Sign out", async () => {
    await openMenu();
    expect(screen.getByText("SP")).toBeInTheDocument();
    expect(await screen.findByRole("menuitem", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Sign out" })).toBeInTheDocument();
  });

  it("signs out and opens sign-in", async () => {
    await openMenu();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Sign out" }));
    await waitFor(() => expect(loadPage).toHaveBeenCalledWith("/sign-in"));
  });

  it("lets the name be changed, but not the email or role", async () => {
    await openSettings();
    expect(screen.getByLabelText("Email")).toHaveAttribute("readonly");
    expect(screen.getByLabelText("Role")).toHaveAttribute("readonly");
    fireEvent.change(screen.getByLabelText("Display name"), { target: { value: "New Name" } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    await waitFor(() => expect(useProfileStore.getState().account?.name).toBe("New Name"));
  });

  it("sends no password change when the two new passwords differ", async () => {
    await openSettings();
    const type = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    // Both new passwords are long enough (15 or more), so only the mismatch stops the change.
    type("Current password", "old-test-password");
    type("New password", "new-test-password");
    type("New password again", "different-password");
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("says a new password is too long when it is over 72 bytes, and sends nothing", async () => {
    await openSettings();
    const type = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    // 87 characters: the contract's 200 allows it, but Supabase Auth refuses more than 72 bytes.
    const passphrase = "correct horse battery staple ".repeat(3);
    type("Current password", "old-test-password");
    type("New password", passphrase);
    type("New password again", passphrase);
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("New password")).toHaveAttribute("aria-invalid", "true");
    expect(toastList.get().at(-1)?.title).toMatch(/^Use a shorter password\./);
  });

  it("saves the chosen mode from the Appearance tab", async () => {
    await openSettings();
    fireEvent.click(screen.getByRole("tab", { name: "Appearance" }));
    fireEvent.click(await screen.findByRole("radio", { name: "Dark" }));
    expect(window.localStorage.getItem(APPEARANCE_KEY)).toContain('"mode":"dark"');
  });

  it("uploads a photo, shows it, and refuses other kinds of file", async () => {
    await openSettings();
    const choose = (type: string) =>
      fireEvent.change(screen.getByLabelText("Choose a profile photo"), {
        target: { files: [new File(["x"], "me", { type })] },
      });

    choose("image/svg+xml");
    expect(resizeAvatar).not.toHaveBeenCalled();

    fetchMock.mockImplementationOnce(async () =>
      Response.json({ ...ACCOUNT, avatarUrl: "data:image/jpeg;base64,AAAA" }),
    );
    choose("image/png");
    await screen.findByRole("button", { name: "Change photo" });
    expect(screen.getByRole("button", { name: "Remove photo" })).toBeInTheDocument();
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe("/api/account/avatar");
  });

  it("asks for another picture when the server refuses this one, and keeps the old", async () => {
    await openSettings();
    fetchMock.mockImplementationOnce(async () => refusal(400, "invalid_request"));
    fireEvent.change(screen.getByLabelText("Choose a profile photo"), {
      target: { files: [new File(["x"], "me", { type: "image/png" })] },
    });
    await waitFor(() =>
      expect(lastToast()?.title).toBe("We could not use this picture. Choose another one."),
    );
    expect(screen.getByRole("button", { name: "Upload photo" })).toBeEnabled();
  });
});

const refusal = (status: number, error: string, headers?: HeadersInit) =>
  Response.json({ error, requestId: "req-1" }, { status, headers });
const lastToast = () => toastList.get().findLast((item) => !item.leaving);

describe("ProfileMenu, what the server refuses (#366)", () => {
  const CURRENT = "old-test-password";
  const NEXT = "new-test-password";

  function fillPasswords() {
    const type = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    type("Current password", CURRENT);
    type("New password", NEXT);
    type("New password again", NEXT);
  }
  const submit = () => fireEvent.click(screen.getByRole("button", { name: "Change password" }));

  it.each([
    [
      "a wrong current password",
      refusal(400, "invalid_request"),
      "Current password",
      "Check your current password and try again.",
    ],
    [
      "a new password Supabase Auth will not take",
      refusal(400, "password_refused"),
      "New password",
      "This password was refused. Choose another one.",
    ],
    [
      "too many attempts",
      refusal(429, "rate_limited", { "Retry-After": "840" }),
      "Current password",
      "Too many attempts. Try again in 14 minutes.",
    ],
    [
      "too many attempts, with no time given",
      refusal(429, "rate_limited"),
      "Current password",
      "Too many attempts. Try again in a few minutes.",
    ],
  ])("marks, describes and focuses the field for %s", async (_name, response, label, words) => {
    await openSettings();
    fillPasswords();
    fetchMock.mockImplementationOnce(async () => response);
    submit();
    const field = screen.getByLabelText(label);
    await waitFor(() => expect(field).toHaveAttribute("aria-invalid", "true"));
    expect(field).toHaveAccessibleDescription(expect.stringContaining(words));
    expect(field).toHaveFocus();
    expect(lastToast()?.title).toBe(words);
    // Nothing typed is lost.
    expect(screen.getByLabelText("New password")).toHaveValue(NEXT);
  });

  it("keeps the wait on screen until a field changes", async () => {
    await openSettings();
    fillPasswords();
    fetchMock.mockImplementationOnce(async () =>
      refusal(429, "rate_limited", { "Retry-After": "900" }),
    );
    submit();
    await waitFor(() => expect(lastToast()?.duration).toBe(0));
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "x" } });
    expect(lastToast()).toBeUndefined();
    expect(screen.getByLabelText("Current password")).not.toHaveAttribute("aria-invalid");
  });

  it("clears the mark when the same words are sent again and accepted", async () => {
    await openSettings();
    fillPasswords();
    fetchMock.mockImplementationOnce(async () => refusal(400, "invalid_request"));
    submit();
    const current = screen.getByLabelText("Current password");
    await waitFor(() => expect(current).toHaveAttribute("aria-invalid", "true"));
    submit();
    await waitFor(() => expect(lastToast()?.title).toBe("Password changed."));
    expect(current).not.toHaveAttribute("aria-invalid");
    expect(current).toHaveValue("");
  });

  it("marks no field when the server is down, as nothing typed is wrong", async () => {
    await openSettings();
    fillPasswords();
    fetchMock.mockImplementationOnce(async () => refusal(500, "internal_error"));
    submit();
    await waitFor(() =>
      expect(lastToast()?.title).toBe("We could not change your password. Try again."),
    );
    for (const label of ["Current password", "New password", "New password again"]) {
      expect(screen.getByLabelText(label)).not.toHaveAttribute("aria-invalid");
    }
  });

  it("marks the name when the server refuses it", async () => {
    await openSettings();
    const name = screen.getByLabelText("Display name");
    fireEvent.change(name, { target: { value: "New Name" } });
    fetchMock.mockImplementationOnce(async () => refusal(400, "invalid_request"));
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    await waitFor(() => expect(name).toHaveAttribute("aria-invalid", "true"));
    expect(name).toHaveAccessibleDescription("Enter a name of up to 80 characters.");
    expect(name).toHaveFocus();
  });

  it("shows the rule of the new password before anything is typed", async () => {
    await openSettings();
    expect(screen.getByLabelText("New password")).toHaveAccessibleDescription(
      "At least 15 characters.",
    );
  });
});

describe("ProfileMenu Admin link", () => {
  const signedInAs = (role: string) =>
    fetchMock.mockImplementation(async () => Response.json({ ...ACCOUNT, role }));
  const loaded = () => screen.findByRole("button", { name: "Account menu for Sample Person" });

  it.each([false, true])("opens /admin for an admin (compact: %s)", async (compact) => {
    signedInAs("admin");
    render(<ProfileMenu adminLink compact={compact} />);
    expect(await screen.findByRole("link", { name: "Admin" })).toHaveAttribute("href", "/admin");
  });

  it.each(["member", "ebmb"])("is not shown to the role %s", async (role) => {
    signedInAs(role);
    render(<ProfileMenu adminLink />);
    await loaded();
    expect(screen.queryByRole("link", { name: "Admin" })).not.toBeInTheDocument();
  });

  it("is not shown where the page does not ask for it, such as the admin area", async () => {
    signedInAs("admin");
    render(<ProfileMenu />);
    await loaded();
    expect(screen.queryByRole("link", { name: "Admin" })).not.toBeInTheDocument();
  });
});
