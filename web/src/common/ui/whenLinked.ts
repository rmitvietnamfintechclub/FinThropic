/**
 * Runs `start` once the graphics card has built `programs`, without making the page wait for it:
 * asking for LINK_STATUS too early froze a first visit for seconds. Returns the cleanup.
 */
export function whenLinked(
  gl: WebGL2RenderingContext,
  programs: WebGLProgram[],
  start: () => (() => void) | undefined,
): () => void {
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  let raf = 0;
  let started = false;
  let cleanup: (() => void) | undefined;
  const check = () => {
    const building =
      parallel &&
      !gl.isContextLost() &&
      programs.some((item) => !gl.getProgramParameter(item, parallel.COMPLETION_STATUS_KHR));
    if (building) {
      raf = requestAnimationFrame(check);
      return;
    }
    started = true;
    cleanup = start();
  };
  check();
  return () => {
    cancelAnimationFrame(raf);
    cleanup?.();
    if (!started) programs.forEach((item) => gl.deleteProgram(item));
  };
}
