import { act, renderHook } from "@testing-library/react";
import type { KeyboardEvent, PointerEvent } from "react";
import { describe, expect, it, vi } from "vitest";
import { useSidebarWidth } from "./useSidebarWidth";

const LIMITS = { min: 288, max: 448 };

/** The few fields of a pointer event the hook reads; the handle holds the pointer capture. */
function pointer(clientX: number) {
  let captured = false;
  return {
    button: 0,
    clientX,
    pointerId: 1,
    preventDefault: () => {},
    currentTarget: {
      setPointerCapture: () => {
        captured = true;
      },
      hasPointerCapture: () => captured,
      releasePointerCapture: () => {
        captured = false;
      },
    },
  } as unknown as PointerEvent<HTMLElement>;
}
const key = (name: string) =>
  ({ key: name, preventDefault: () => {} }) as unknown as KeyboardEvent<HTMLElement>;

/** Press at x = 288, move to `to` and let go. Returns the hook and the close callback. */
function drag(to: number) {
  const onClose = vi.fn();
  const hook = renderHook(() => useSidebarWidth(onClose, LIMITS));
  const down = pointer(288);
  act(() => hook.result.current.onPointerDown(down));
  const move = { ...down, clientX: to } as PointerEvent<HTMLElement>;
  act(() => hook.result.current.onPointerMove(move));
  return { hook, onClose, move, up: () => act(() => hook.result.current.onPointerUp(move)) };
}

describe("useSidebarWidth", () => {
  it("starts at the narrowest width", () => {
    const { result } = renderHook(() => useSidebarWidth(() => {}, LIMITS));
    expect(result.current.width).toBe(288);
  });

  it("follows the pointer and stays within the limits", () => {
    const wider = drag(368);
    expect(wider.hook.result.current.width).toBe(368);
    const widest = drag(900);
    expect(widest.hook.result.current.width).toBe(448);
    const narrowest = drag(250);
    expect(narrowest.hook.result.current.width).toBe(288);
    expect(narrowest.hook.result.current.closing).toBe(false);
  });

  it("moves 16 px with the arrow keys and jumps with Home and End, never closing", () => {
    const onClose = vi.fn();
    const { result } = renderHook(() => useSidebarWidth(onClose, LIMITS));
    act(() => result.current.onKeyDown(key("ArrowRight")));
    expect(result.current.width).toBe(304);
    act(() => result.current.onKeyDown(key("ArrowLeft")));
    act(() => result.current.onKeyDown(key("ArrowLeft")));
    expect(result.current.width).toBe(288);
    act(() => result.current.onKeyDown(key("End")));
    expect(result.current.width).toBe(448);
    act(() => result.current.onKeyDown(key("Home")));
    expect(result.current.width).toBe(288);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("warns past the margin, closes on release and goes back to the narrowest width", () => {
    const { hook, onClose, up } = drag(100);
    expect(hook.result.current.closing).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
    up();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(hook.result.current.closing).toBe(false);
    expect(hook.result.current.width).toBe(288);
  });

  it("cancels when the pointer comes back before release", () => {
    const { hook, onClose, move, up } = drag(100);
    const back = { ...move, clientX: 300 } as PointerEvent<HTMLElement>;
    act(() => hook.result.current.onPointerMove(back));
    expect(hook.result.current.closing).toBe(false);
    up();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("resets to the narrowest width", () => {
    const { hook } = drag(400);
    expect(hook.result.current.width).toBe(400);
    act(() => hook.result.current.reset());
    expect(hook.result.current.width).toBe(288);
  });
});
