import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "@/common/ui/toast/Toaster";
import { toast, TOAST_EXIT_MS } from "@/common/ui/toast/toastStore";
import { SignIn } from ".";

const { replace } = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("@/utils/loadPage", () => ({ loadPage: replace }));

function answer(status: number, body: unknown = {}, headers?: Record<string, string>) {
  const fetchMock = vi
    .fn()
    .mockResolvedValue(new Response(JSON.stringify(body), { status, headers }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const emailField = () => screen.getByLabelText("Email");
const passwordField = () => screen.getByLabelText("Password");

function submit(email = "name@example.com", password = "test-only-password") {
  fireEvent.change(emailField(), { target: { value: email } });
  fireEvent.change(passwordField(), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: /sign in/i }));
}

/** The form with the site's toast area, as the root layout provides it. */
const renderSignIn = () =>
  render(
    <>
      <SignIn />
      <Toaster />
    </>,
  );

/** A closed toast stays for its exit animation. */
const gone = (text: string | RegExp) => waitFor(() => expect(screen.queryByText(text)).toBeNull());

afterEach(() => {
  cleanup();
  toast.reset();
  replace.mockClear();
  vi.unstubAllGlobals();
});

describe("SignIn", () => {
  it("has one heading, the account line and no way to register", () => {
    renderSignIn();
    expect(screen.getByRole("heading", { level: 1 }).textContent?.trim()).toBe(
      "Use your group account",
    );
    expect(
      screen.getByText("Accounts are created by the club's Executive Board."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/register|sign up|create an account/i)).toBeNull();
  });

  it("names each missing field, focuses the first and sends nothing", () => {
    const fetchMock = answer(200, { role: "member" });
    renderSignIn();
    submit("not-an-email", "");
    expect(screen.getByText("Enter an email like name@rmit.edu.vn.")).toBeInTheDocument();
    expect(screen.getByText("Enter your password.")).toBeInTheDocument();
    expect(emailField()).toHaveAttribute("aria-invalid", "true");
    expect(emailField()).toHaveFocus();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("removes the format messages after 3 seconds", () => {
    vi.useFakeTimers();
    try {
      renderSignIn();
      submit("not-an-email", "");
      act(() => vi.advanceTimersByTime(2999));
      expect(screen.getByText("Enter your password.")).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(1));
      expect(emailField()).not.toHaveAttribute("aria-invalid");
      act(() => vi.advanceTimersByTime(TOAST_EXIT_MS));
      expect(screen.queryByText("Enter your password.")).toBeNull();
      expect(screen.queryByText("Enter an email like name@rmit.edu.vn.")).toBeNull();
      expect(emailField()).not.toHaveAttribute("aria-invalid");
    } finally {
      vi.useRealTimers();
    }
  });

  it("removes the format messages as soon as a field changes", async () => {
    renderSignIn();
    submit("not-an-email", "");
    fireEvent.change(emailField(), { target: { value: "name@example.com" } });
    expect(emailField()).not.toHaveAttribute("aria-invalid");
    await gone("Enter your password.");
    await gone("Enter an email like name@rmit.edu.vn.");
  });

  it("removes a server message when a field changes", async () => {
    answer(401, { error: "unauthenticated" });
    renderSignIn();
    submit();
    expect(await screen.findByText("Email or password is wrong.")).toBeInTheDocument();
    fireEvent.change(passwordField(), { target: { value: "another" } });
    await gone("Email or password is wrong.");
  });

  it.each([
    ["member", "/chat"],
    ["ebmb", "/chat"],
    ["admin", "/admin"],
  ])("sends a signed-in %s to %s", async (role, path) => {
    answer(200, { role });
    renderSignIn();
    submit();
    await waitFor(() => expect(replace).toHaveBeenCalledWith(path));
  });

  it("shows the same words for a wrong password and keeps only the email", async () => {
    answer(401, { error: "unauthenticated" });
    renderSignIn();
    submit();
    expect(await screen.findByText("Email or password is wrong.")).toBeInTheDocument();
    expect(emailField()).toHaveValue("name@example.com");
    expect(passwordField()).toHaveValue("");
    expect(replace).not.toHaveBeenCalled();
  });

  it("explains a deactivated account", async () => {
    answer(403, { error: "forbidden" });
    renderSignIn();
    submit();
    expect(await screen.findByText(/This account is no longer active/)).toBeInTheDocument();
  });

  it("says how long to wait and blocks another attempt", async () => {
    answer(429, { error: "rate_limited" }, { "Retry-After": "300" });
    renderSignIn();
    submit();
    expect(
      await screen.findByText("Too many attempts. Try again in 5 minutes."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /sign in/i })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    // The countdown message cannot be closed while the button is disabled.
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  });

  it("says sign-in is unavailable when the route is missing, and keeps what was typed", async () => {
    answer(404, { error: "not_found" });
    renderSignIn();
    submit();
    expect(await screen.findByText(/Sign-in isn't available right now/)).toBeInTheDocument();
    expect(passwordField()).toHaveValue("test-only-password");
  });

  it("uses a real submit button, so Enter in a field can sign in", () => {
    renderSignIn();
    expect(screen.getByRole("button", { name: "Sign in" })).toHaveAttribute("type", "submit");
  });

  it("fills the logo by half for each finished field", () => {
    vi.useFakeTimers();
    try {
      const { container } = renderSignIn();
      const progress = () =>
        container.querySelector("[data-progress]")?.getAttribute("data-progress");
      expect(progress()).toBe("0");

      fireEvent.change(emailField(), { target: { value: "name@example.com" } });
      expect(progress()).toBe("0");
      act(() => vi.advanceTimersByTime(700));
      expect(progress()).toBe("0.5");

      fireEvent.change(passwordField(), { target: { value: "test-only-password" } });
      fireEvent.blur(passwordField());
      expect(progress()).toBe("1");

      fireEvent.change(emailField(), { target: { value: "name@" } });
      expect(progress()).toBe("0.5");
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not count an email that is not finished yet", () => {
    const { container } = renderSignIn();
    fireEvent.change(emailField(), { target: { value: "name" } });
    fireEvent.blur(emailField());
    expect(container.querySelector("[data-progress]")).toHaveAttribute("data-progress", "0");
  });

  it("shows and hides the password", () => {
    renderSignIn();
    expect(passwordField()).toHaveAttribute("type", "password");
    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(passwordField()).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Hide password" })).toBeInTheDocument();
  });
});
