/**
 * Runs `start` once the graphics card has built `programs`, without making the page wait for it:
 * asking for LINK_STATUS too early froze a first visit for seconds. If one does not build, all are
 * deleted and `onFail` runs instead. Returns the cleanup.
 */
export function whenLinked(
  gl: WebGL2RenderingContext,
  programs: WebGLProgram[],
  start: () => (() => void) | undefined,
  onFail?: () => void,
): () => void {
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  let raf = 0;
  let settled = false;
  let cleanup: (() => void) | undefined;
  const release = () => programs.forEach((item) => gl.deleteProgram(item));
  const check = () => {
    const building =
      parallel &&
      !gl.isContextLost() &&
      programs.some((item) => !gl.getProgramParameter(item, parallel.COMPLETION_STATUS_KHR));
    if (building) {
      raf = requestAnimationFrame(check);
      return;
    }
    settled = true;
    if (programs.every((item) => gl.getProgramParameter(item, gl.LINK_STATUS))) {
      cleanup = start();
      return;
    }
    release();
    onFail?.();
  };
  check();
  return () => {
    cancelAnimationFrame(raf);
    cleanup?.();
    if (!settled) release();
  };
}
