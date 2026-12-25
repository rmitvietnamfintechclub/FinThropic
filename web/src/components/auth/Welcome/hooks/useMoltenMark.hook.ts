"use client";

import { useEffect, useRef } from "react";
import { whenLinked } from "@/common/ui/whenLinked";
import { FRAGMENT, VERTEX } from "../constants/moltenMark.shader";
import { useMotion } from "./useMotion.hook";

type Scene = { x: number; y: number; time: number; birth: number; dive: number };

/** From the first drop to the finished mark. */
const BIRTH_S = 3.4;
// Where in the scroll through the opening the view starts to dive, and where gold fills it.
const DIVE_FROM = 0.03;
const DIVE_TO = 0.4;
// The mark sits above the middle, by this share of half the window, to leave room for the words.
const LIFT = 0.31;
const LIFT_ON_PHONE = 0.27;
// How far the camera stands from the mark: further off means smaller.
const AWAY = 3.9;
const AWAY_ON_PHONE = 2.6;
// Below this window height the mark shrinks, as the words do not.
const ROOMY_HEIGHT = 900;

// Sharpness, in canvas pixels per CSS pixel. A finished mark is looked at, so it stays sharp;
// movement hides fewer pixels, and has to stay smooth.
const AT_REST = { sharpest: 2, coarsest: 1.25 };
const MOVING = { sharpest: 1.5, coarsest: 0.75 };
const SLOW_FRAME_MS = 24;
// A longer gap is a hidden tab or a stall elsewhere, not a slow graphics card.
const STALL_MS = 200;
const SLOW_FRAMES = 12;

function buildProgram(gl: WebGL2RenderingContext) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) continue;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  return program;
}

function createPainter(gl: WebGL2RenderingContext, program: WebGLProgram) {
  const at = (name: string) => gl.getUniformLocation(program, name);
  const resolution = at("uResolution");
  const pointer = at("uPointer");
  const time = at("uTime");
  const birth = at("uBirth");
  const dive = at("uDive");
  const lift = at("uLift");
  const away = at("uAway");
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "aPosition");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  gl.useProgram(program);
  return {
    paint(scene: Scene, scale: number) {
      const canvas = gl.canvas as HTMLCanvasElement;
      const width = Math.round(canvas.clientWidth * scale);
      const height = Math.round(canvas.clientHeight * scale);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
      gl.uniform2f(resolution, width, height);
      gl.uniform2f(pointer, scene.x, scene.y);
      gl.uniform1f(time, scene.time);
      gl.uniform1f(birth, scene.birth);
      gl.uniform1f(dive, scene.dive);
      const phone = width < height;
      const shrink = Math.max(1, Math.sqrt(ROOMY_HEIGHT / canvas.clientHeight));
      gl.uniform1f(lift, ((phone ? LIFT_ON_PHONE : LIFT) * height) / Math.min(width, height));
      gl.uniform1f(away, phone ? AWAY_ON_PHONE : AWAY * shrink);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
  };
}

/** Picks the sharpness: a graphics card that cannot keep up gets fewer pixels, within limits. */
export function createSharpness({ sharpest, coarsest }: { sharpest: number; coarsest: number }) {
  let scale = Math.min(Math.max(window.devicePixelRatio || 1, coarsest), sharpest);
  let slow = 0;
  return (gap: number) => {
    slow = gap > SLOW_FRAME_MS && gap < STALL_MS ? slow + 1 : Math.max(0, slow - 1);
    if (slow > SLOW_FRAMES) {
      scale = Math.max(coarsest, scale * 0.75);
      slow = 0;
    }
    return scale;
  };
}

/** The mouse from -1 to 1 on both axes, following with a little delay. */
function followMouse() {
  const now = { x: 0, y: 0 };
  const target = { x: 0, y: 0 };
  const onMove = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    target.x = (event.clientX / window.innerWidth) * 2 - 1;
    target.y = 1 - (event.clientY / window.innerHeight) * 2;
  };
  window.addEventListener("pointermove", onMove, { passive: true });
  return {
    next() {
      now.x += (target.x - now.x) * 0.07;
      now.y += (target.y - now.y) * 0.07;
      return now;
    },
    stop: () => window.removeEventListener("pointermove", onMove),
  };
}

/** How far the reader has scrolled through `track`, 0 to 1. */
function scrolledThrough(track: HTMLElement) {
  const box = track.getBoundingClientRect();
  const travel = box.height - window.innerHeight;
  return travel > 10 ? Math.min(1, Math.max(0, -box.top / travel)) : 0;
}

/** 0 before `from`, 1 after `to`, smooth in between. */
function smoothstep(from: number, to: number, value: number) {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/** Calls `draw` with the milliseconds since the last frame, only while `element` is on screen. */
function loopWhileVisible(element: HTMLElement, draw: (gap: number) => void) {
  let raf = 0;
  let last = 0;
  const frame = (now: number) => {
    draw(last ? now - last : 16);
    last = now;
    raf = requestAnimationFrame(frame);
  };
  const observer = new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(raf);
    last = 0;
    if (entry.isIntersecting) raf = requestAnimationFrame(frame);
  });
  observer.observe(element);
  return () => {
    observer.disconnect();
    cancelAnimationFrame(raf);
  };
}

/** Draws the liquid metal mark: born by the clock, dived into by the scroll through `.opening`. */
export function useMoltenMark() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const track = canvas?.closest<HTMLElement>(".opening");
    if (!canvas || !track) return;
    const { drawn, open } = useMotion.getState();
    // Without the metal: the plain logo, and nothing to scroll through ([data-flat] in opening.css).
    const flatten = () => {
      track.dataset.flat = "";
      open();
    };
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      flatten();
      return;
    }
    const gl = canvas.getContext("webgl2", { antialias: false });
    if (!gl) {
      flatten();
      return;
    }
    const program = buildProgram(gl);
    const start = () => {
      const painter = createPainter(gl, program);
      const atRest = createSharpness(AT_REST);
      const moving = createSharpness(MOVING);
      const mouse = followMouse();
      let time = 0;
      const stop = loopWhileVisible(canvas, (gap) => {
        if (!useMotion.getState().paused) time += Math.min(gap, 50) / 1000;
        const birth = Math.min(1, time / BIRTH_S);
        const dive = smoothstep(DIVE_FROM, DIVE_TO, scrolledThrough(track));
        if (birth === 1 || dive > 0) open();
        const sharpness = birth === 1 && dive === 0 ? atRest : moving;
        painter.paint({ ...mouse.next(), time, birth, dive }, sharpness(gap));
        drawn();
      });
      return () => {
        stop();
        mouse.stop();
        painter.dispose();
      };
    };
    return whenLinked(gl, [program], start, flatten);
  }, []);
  return ref;
}
