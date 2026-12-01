import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "./Toaster";
import { toast, TOAST_EXIT_MS } from "./toastStore";

const show = (extra: Partial<Parameters<typeof toast.show>[0]> = {}) =>
  act(() => toast.show({ id: "t", tone: "error", title: "Saved", duration: 3000, ...extra }));
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  toast.reset();
  vi.useRealTimers();
});

describe("Toaster", () => {
  it("closes a toast when its time is up and tells the caller once", () => {
    const onClose = vi.fn();
    render(<Toaster />);
    show({ onClose });
    expect(screen.getByRole("alert")).toHaveTextContent("Saved");
    wait(3000 + TOAST_EXIT_MS);
    expect(screen.queryByText("Saved")).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps a toast without a duration until its close button is used", () => {
    render(<Toaster />);
    show({ duration: 0 });
    wait(60_000);
    expect(screen.getByText("Saved")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    wait(TOAST_EXIT_MS);
    expect(screen.queryByText("Saved")).toBeNull();
  });

  it("offers no way to close a toast that is not dismissible", () => {
    render(<Toaster />);
    show({ dismissible: false });
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  });

  it("replaces a toast with the same id and starts its time again", () => {
    render(<Toaster />);
    show();
    wait(2000);
    show({ title: "Saved again" });
    wait(2000);
    expect(screen.queryByText("Saved")).toBeNull();
    expect(screen.getByText("Saved again")).toBeInTheDocument();
  });
});
