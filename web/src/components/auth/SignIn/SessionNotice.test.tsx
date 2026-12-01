import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toast, toastList } from "@/common/ui/toast/toastStore";
import { HttpError } from "@/utils/http";
import { leaveIfSignedOut } from "@/utils/leaveIfSignedOut";
import { SignIn } from "./index";

const { loadPage } = vi.hoisted(() => ({ loadPage: vi.fn() }));
vi.mock("@/utils/loadPage", () => ({ loadPage }));

const titles = () => toastList.get().map((item) => item.title);
const MESSAGE = "Your session has ended. Sign in again.";

afterEach(() => {
  cleanup();
  toast.reset();
  window.sessionStorage.clear();
});

describe("an ended session", () => {
  it("still shows its message after the full reload of the sign-in page", async () => {
    expect(leaveIfSignedOut(new HttpError(401, "x"))).toBe(true);
    expect(loadPage).toHaveBeenCalledWith("/sign-in");
    // A real reload throws away everything in memory, the toasts too.
    toast.reset();
    render(<SignIn />);
    await waitFor(() => expect(titles()).toContain(MESSAGE));
  });

  it("shows the message once only", async () => {
    leaveIfSignedOut(new HttpError(401, "x"));
    toast.reset();
    render(<SignIn />);
    await waitFor(() => expect(titles()).toContain(MESSAGE));
    cleanup();
    toast.reset();
    render(<SignIn />);
    expect(titles()).not.toContain(MESSAGE);
  });

  it("is not claimed for another error, or on an ordinary visit", () => {
    expect(leaveIfSignedOut(new HttpError(500, "x"))).toBe(false);
    render(<SignIn />);
    expect(titles()).toEqual([]);
  });
});
