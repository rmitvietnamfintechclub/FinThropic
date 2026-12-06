import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toast } from "@/common/ui/toast/toastStore";
import { useCopyText } from "./useCopyText.hook";

const LABELS = { id: "t", done: "Done.", failed: "Failed", failedLines: ["Copy it by hand."] };

afterEach(() => {
  toast.reset();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("useCopyText", () => {
  it("writes the text, sets copied for two seconds and shows a success toast", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const show = vi.spyOn(toast, "show");
    const { result } = renderHook(() => useCopyText(LABELS));
    await act(async () => {
      await result.current.copy("hello");
    });
    expect(writeText).toHaveBeenCalledWith("hello");
    expect(result.current.copied).toBe(true);
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ tone: "success", title: "Done." }));
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(result.current.copied).toBe(false);
  });

  it("shows the error toast when the clipboard refuses", async () => {
    const writeText = vi.fn(async () => {
      throw new Error("denied");
    });
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const show = vi.spyOn(toast, "show");
    const { result } = renderHook(() => useCopyText(LABELS));
    await act(async () => {
      await result.current.copy("x");
    });
    expect(result.current.copied).toBe(false);
    expect(show).toHaveBeenCalledWith(
      expect.objectContaining({ tone: "error", title: "Failed", lines: ["Copy it by hand."] }),
    );
  });

  it("shows the error toast on a page with no clipboard", async () => {
    vi.stubGlobal("navigator", {});
    const show = vi.spyOn(toast, "show");
    const { result } = renderHook(() => useCopyText(LABELS));
    await act(async () => {
      await result.current.copy("x");
    });
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ tone: "error" }));
  });
});
