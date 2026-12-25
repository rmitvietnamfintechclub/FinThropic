import { describe, expect, it, vi } from "vitest";
import { whenLinked } from "./whenLinked";

const LINK_STATUS = 1;
const COMPLETION_STATUS_KHR = 2;

const fakeGl = (state: { built: boolean; linked: boolean }) => {
  const deleteProgram = vi.fn();
  const gl = {
    LINK_STATUS,
    getExtension: () => ({ COMPLETION_STATUS_KHR }),
    isContextLost: () => false,
    getProgramParameter: (_: WebGLProgram, name: number) =>
      name === LINK_STATUS ? state.linked : state.built,
    deleteProgram,
  } as unknown as WebGL2RenderingContext;
  return { gl, deleteProgram };
};
const program = {} as WebGLProgram;

describe("whenLinked", () => {
  it("waits for the card, then starts and hands back the cleanup", async () => {
    const state = { built: false, linked: true };
    const { gl, deleteProgram } = fakeGl(state);
    const cleanup = vi.fn();
    const start = vi.fn(() => cleanup);
    const stop = whenLinked(gl, [program], start);
    expect(start).not.toHaveBeenCalled();
    state.built = true;
    await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
    stop();
    expect(cleanup).toHaveBeenCalledOnce();
    expect(deleteProgram).not.toHaveBeenCalled();
  });

  it("frees the programs and reports it when one does not link", () => {
    const { gl, deleteProgram } = fakeGl({ built: true, linked: false });
    const start = vi.fn();
    const onFail = vi.fn();
    whenLinked(gl, [program], start, onFail)();
    expect(start).not.toHaveBeenCalled();
    expect(onFail).toHaveBeenCalledOnce();
    expect(deleteProgram).toHaveBeenCalledOnce();
  });

  it("frees the programs when stopped before they are built", () => {
    const { gl, deleteProgram } = fakeGl({ built: false, linked: false });
    const start = vi.fn();
    whenLinked(gl, [program], start)();
    expect(start).not.toHaveBeenCalled();
    expect(deleteProgram).toHaveBeenCalledOnce();
  });
});
