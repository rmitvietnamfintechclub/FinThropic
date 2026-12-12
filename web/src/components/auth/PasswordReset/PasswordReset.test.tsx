import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "@/common/ui/toast/Toaster";
import { toast } from "@/common/ui/toast/toastStore";
import { ForgotPassword, SetPassword } from ".";

// The shape of a Supabase token hash (56 hex characters), built so no scanner takes it for a key.
const TOKEN_HASH = "0f".repeat(28);
const PASSWORD = "four words make one";

/** The server answers every request with this status, and the body for an error. */
function answer(status: number, headers?: Record<string, string>) {
  const body = status >= 400 ? JSON.stringify({ error: "x", requestId: "r1" }) : null;
  const fetchMock = vi.fn().mockResolvedValue(new Response(body, { status, headers }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** What the page sent, as JSON. */
const sent = (fetchMock: ReturnType<typeof answer>) =>
  JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body)) as unknown;

const heading = () => screen.getByRole("heading", { level: 1 }).textContent?.replace(/\s+/g, " ");

afterEach(() => {
  cleanup();
  toast.reset();
  vi.unstubAllGlobals();
});

describe("ForgotPassword", () => {
  const renderForm = () =>
    render(
      <>
        <ForgotPassword />
        <Toaster />
      </>,
    );
  const ask = (email: string) => {
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: email } });
    fireEvent.click(screen.getByRole("button", { name: "Send the link" }));
  };

  it("asks for the email and links back to sign-in", () => {
    renderForm();
    expect(heading()).toContain("Forgot your password?");
    expect(screen.getByLabelText("Email")).toHaveAttribute("autocomplete", "email");
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in");
  });

  it("marks a malformed email and sends nothing", () => {
    const fetchMock = answer(202);
    renderForm();
    ask("not-an-email");
    expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Email")).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveTextContent("Enter an email like name@rmit.edu.vn.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the trimmed email and says the same for any address: check your email", async () => {
    const fetchMock = answer(202);
    renderForm();
    ask("  someone@rmit.edu.vn ");

    expect(await screen.findByText("someone@rmit.edu.vn")).toBeInTheDocument();
    expect(heading()).toContain("Check your email");
    expect(screen.getByText(/has an account, a link to set a new password/)).toBeInTheDocument();
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/auth/forgot-password");
    expect(sent(fetchMock)).toEqual({ email: "someone@rmit.edu.vn" });
    expect(screen.getByRole("link", { name: "Back to sign in" })).toHaveAttribute(
      "href",
      "/sign-in",
    );
  });

  it("goes back to the form to ask again", async () => {
    answer(202);
    renderForm();
    ask("someone@rmit.edu.vn");
    fireEvent.click(await screen.findByRole("button", { name: "ask again" }));
    expect(screen.getByLabelText("Email")).toHaveValue("someone@rmit.edu.vn");
  });

  it("says how long to wait after too many requests, and keeps the form", async () => {
    answer(429, { "Retry-After": "900" });
    renderForm();
    ask("someone@rmit.edu.vn");
    expect(
      await screen.findByText("Too many requests. Try again in 15 minutes."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveValue("someone@rmit.edu.vn");
  });

  it("says the service is down when the server fails", async () => {
    answer(500);
    renderForm();
    ask("someone@rmit.edu.vn");
    expect(
      await screen.findByText("Password reset isn't available right now. Try again in a minute."),
    ).toBeInTheDocument();
  });
});

describe("SetPassword", () => {
  const renderForm = (
    link: { tokenHash?: string; type?: string } = { tokenHash: TOKEN_HASH, type: "recovery" },
  ) =>
    render(
      <>
        <SetPassword tokenHash={link.tokenHash} type={link.type} />
        <Toaster />
      </>,
    );
  const choose = (password: string, again = password) => {
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: password } });
    fireEvent.change(screen.getByLabelText("New password again"), { target: { value: again } });
    fireEvent.click(screen.getByRole("button", { name: "Set password" }));
  };

  it.each([
    ["no token", undefined, "recovery"],
    ["a malformed token", "not a token!", "recovery"],
    ["another link type", TOKEN_HASH, "magiclink"],
  ])("says the link does not work for %s, and offers a new one", (_case, tokenHash, type) => {
    renderForm({ tokenHash, type });
    expect(heading()).toContain("This link doesn't work");
    expect(screen.queryByLabelText("New password")).toBeNull();
    expect(screen.getByRole("link", { name: "Ask for a new link" })).toHaveAttribute(
      "href",
      "/forgot-password",
    );
  });

  it("asks for a new password from a reset link, and for a first one from an invitation", () => {
    renderForm({ tokenHash: TOKEN_HASH, type: "recovery" });
    expect(heading()).toContain("Set a new password");
    cleanup();
    renderForm({ tokenHash: TOKEN_HASH, type: "invite" });
    expect(heading()).toContain("Set your password");
  });

  it("states the rule under the field", () => {
    renderForm();
    expect(screen.getByLabelText("New password")).toHaveAccessibleDescription(
      "At least 15 characters. A few words you will remember make a good one.",
    );
  });

  it("refuses a password under 15 characters and sends nothing", () => {
    const fetchMock = answer(204);
    renderForm();
    choose("fourteen chars");
    expect(screen.getByLabelText("New password")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("New password")).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveTextContent("Use at least 15 characters.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a password over 72 bytes and says what the limit means", () => {
    const fetchMock = answer(204);
    renderForm();
    // 61 characters, but 87 bytes: most letters with a mark take 2 or 3.
    choose("Những người bạn đồng hành của câu lạc bộ thường xuyên học tập");
    expect(screen.getByLabelText("New password")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toHaveTextContent(/^Use a shorter password\./);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses two different passwords and sends nothing", () => {
    const fetchMock = answer(204);
    renderForm();
    choose(PASSWORD, `${PASSWORD}!`);
    expect(screen.getByLabelText("New password again")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toHaveTextContent("The two passwords are not the same.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the link and the password as typed, then sends the person to sign in", async () => {
    const fetchMock = answer(204);
    renderForm();
    choose(` ${PASSWORD} `);

    await waitFor(() => expect(heading()).toContain("Password set"));
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/auth/set-password");
    expect(sent(fetchMock)).toEqual({
      tokenHash: TOKEN_HASH,
      type: "recovery",
      password: ` ${PASSWORD} `,
    });
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in");
    expect(screen.queryByLabelText("New password")).toBeNull();
  });

  it("says the link has expired when the server refuses it", async () => {
    answer(401);
    renderForm();
    choose(PASSWORD);
    expect(
      await screen.findByText(/This link has expired or was already used/),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ask for a new link" })).toBeInTheDocument();
  });

  it("says the password was refused and offers a new link when the server refuses it", async () => {
    answer(400);
    renderForm();
    choose(PASSWORD);
    expect(await screen.findByText(/This password was refused/)).toBeInTheDocument();
    expect(heading()).toContain("Password refused");
    expect(screen.getByText("Ask for a new link and use the latest email.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ask for a new link" })).toBeInTheDocument();
    expect(screen.queryByLabelText("New password")).toBeNull();
  });

  it("sends an invited person to an admin for a new invitation", async () => {
    answer(401);
    renderForm({ tokenHash: TOKEN_HASH, type: "invite" });
    choose(PASSWORD);
    expect(
      await screen.findByText("Ask a club admin to send you a new invitation."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Ask for a new link" })).toBeNull();
  });

  it("says how long to wait after too many attempts, and keeps the form", async () => {
    answer(429, { "Retry-After": "60" });
    renderForm();
    choose(PASSWORD);
    expect(
      await screen.findByText("Too many attempts. Try again in 1 minute."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("New password")).toHaveValue(PASSWORD);
  });

  it("shows and hides both passwords with one button", () => {
    renderForm();
    fireEvent.click(screen.getByRole("button", { name: "Show passwords" }));
    expect(screen.getByLabelText("New password")).toHaveAttribute("type", "text");
    expect(screen.getByLabelText("New password again")).toHaveAttribute("type", "text");
    fireEvent.click(screen.getByRole("button", { name: "Hide passwords" }));
    expect(screen.getByLabelText("New password")).toHaveAttribute("type", "password");
  });
});
