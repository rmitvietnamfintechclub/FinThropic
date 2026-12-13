import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { APPEARANCE_KEY, appearanceStore } from "@/common/ui/appearance/appearanceStore";
import { toastList } from "@/common/ui/toast/toastStore";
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
