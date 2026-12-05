import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUploadProgress } from "./useUploadProgress.hook";

// Time is driven by hand: requestAnimationFrame runs on a fake clock.
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16),
  );
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useUploadProgress", () => {
  it("never moves faster than its speed limit, even when the upload is already over", () => {
    const { result } = renderHook(() => useUploadProgress(1, true, false));
    act(() => vi.advanceTimersByTime(500));
    // 0.55 per second: after half a second it cannot be past 0.28 (plus one frame of slack).
    expect(result.current.shown).toBeLessThanOrEqual(0.32);
    expect(result.current.shown).toBeGreaterThan(0);
    expect(result.current.phase).toBe("carrying");
  });

  it("ends done, after filling, when every file arrived", () => {
    const { result } = renderHook(() => useUploadProgress(1, true, false));
    act(() => vi.advanceTimersByTime(3000));
    expect(result.current.shown).toBe(1);
    expect(result.current.phase).toBe("done");
  });

  it("ends partial, never green, when a file did not transfer", () => {
    const { result } = renderHook(() => useUploadProgress(1, true, true));
    act(() => vi.advanceTimersByTime(3000));
    expect(result.current.shown).toBe(1);
    expect(result.current.phase).toBe("partial");
  });

  it("does not reach 100% while the files are still going", () => {
    const { result } = renderHook(() => useUploadProgress(0, false, false));
    act(() => vi.advanceTimersByTime(20000));
    expect(result.current.shown).toBeLessThan(0.9);
    expect(result.current.phase).toBe("carrying");
  });

  it("turns from partial to done when a retry succeeds after the pill has ended", () => {
    const { result, rerender } = renderHook(({ problem }) => useUploadProgress(1, true, problem), {
      initialProps: { problem: true },
    });
    act(() => vi.advanceTimersByTime(3000));
    expect(result.current.phase).toBe("partial");
    rerender({ problem: false });
    act(() => vi.advanceTimersByTime(3000));
    expect(result.current.phase).toBe("done");
  });

  it("turns from done to partial when a problem appears after the pill has ended", () => {
    const { result, rerender } = renderHook(({ problem }) => useUploadProgress(1, true, problem), {
      initialProps: { problem: false },
    });
    act(() => vi.advanceTimersByTime(3000));
    expect(result.current.phase).toBe("done");
    rerender({ problem: true });
    act(() => vi.advanceTimersByTime(3000));
    expect(result.current.phase).toBe("partial");
  });
});
