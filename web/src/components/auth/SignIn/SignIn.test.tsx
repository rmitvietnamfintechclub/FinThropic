import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

  it("links to the forgot password page", () => {
    renderSignIn();
    expect(screen.getByRole("link", { name: "Forgot password?" })).toHaveAttribute(
      "href",
      "/forgot-password",
    );
  });

  it("names each missing field, focuses the first and sends nothing", () => {
    const fetchMock = answer(200, { role: "member" });
    renderSignIn();
    submit("not-an-email", "");
    const alert = screen.getByRole("alert");
    expect(within(alert).getByText("Enter an email like name@rmit.edu.vn.")).toBeInTheDocument();
    expect(within(alert).getByText("Enter your password.")).toBeInTheDocument();
    expect(emailField()).toHaveAttribute("aria-invalid", "true");
    expect(emailField()).toHaveFocus();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("removes the format toast after 3 seconds but keeps the fields marked until edited", () => {
    vi.useFakeTimers();
    try {
      renderSignIn();
      submit("not-an-email", "");
      act(() => vi.advanceTimersByTime(2999));
      expect(screen.getByText("Check your details")).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(1 + TOAST_EXIT_MS));
      expect(screen.queryByText("Check your details")).toBeNull();
      // A message missed in 3 seconds can still be found on the field (#127).
      expect(emailField()).toHaveAttribute("aria-invalid", "true");
      expect(emailField()).toHaveAccessibleDescription("Enter an email like name@rmit.edu.vn.");
      expect(passwordField()).toHaveAttribute("aria-invalid", "true");
      fireEvent.change(passwordField(), { target: { value: "x" } });
      expect(emailField()).not.toHaveAttribute("aria-invalid");
      expect(passwordField()).not.toHaveAttribute("aria-invalid");
    } finally {
      vi.useRealTimers();
    }
  });

  it("describes each field in error with the words of the toast", () => {
    renderSignIn();
    submit("not-an-email", "");
    expect(emailField()).toHaveAccessibleDescription("Enter an email like name@rmit.edu.vn.");
    expect(passwordField()).toHaveAccessibleDescription("Enter your password.");
    expect(screen.getByRole("alert")).toHaveTextContent("Check your details");
  });

  it("focuses the password when it is the only field in error", () => {
    renderSignIn();
    submit("name@example.com", "");
    expect(emailField()).not.toHaveAttribute("aria-invalid");
    expect(emailField()).not.toHaveAttribute("aria-describedby");
    expect(passwordField()).toHaveAttribute("aria-invalid", "true");
    expect(passwordField()).toHaveFocus();
  });

  it("announces the loading state and makes the fields read only", async () => {
    let finish: (response: Response) => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn().mockReturnValue(new Promise<Response>((resolve) => (finish = resolve))),
    );
    renderSignIn();
    submit();
    expect(await screen.findByText("Signing in…", { selector: "[role=status]" })).toBeVisible();
    expect(emailField()).toHaveAttribute("readonly");
    expect(passwordField()).toHaveAttribute("readonly");
    expect(screen.getByRole("button", { name: "Signing in" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await act(async () =>
      finish(new Response(JSON.stringify({ role: "member" }), { status: 200 })),
    );
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/chat"));
  });

  it("puts focus on the password after wrong details", async () => {
    answer(401, { error: "unauthenticated" });
    renderSignIn();
    submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("Email or password is wrong.");
    expect(passwordField()).toHaveFocus();
    expect(emailField()).not.toHaveAttribute("readonly");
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
