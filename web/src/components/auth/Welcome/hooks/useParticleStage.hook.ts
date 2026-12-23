"use client";

import { useEffect, useRef } from "react";
import { afterIntro } from "@/common/ui/brand/useReveal";
import { buildShapes, FLOATS_PER_POINT, morphAt } from "./particleShapes";

const MAX_PIXEL_RATIO = 1.5;
const BIRTH_SECONDS = 2.2;
const BLAST_SECONDS = 1.6;
const PHONE = 768;
/** Slower than about 28 frames a second: draw fewer points. */
const SLOW_FRAME_SECONDS = 0.036;
/** Off the stage, on its middle line: it pushes nothing and turns nothing. */
const FAR = [0, 99];

const VERTEX = `
attribute vec3 fromPos; attribute vec3 fromColor; attribute vec3 toPos; attribute vec3 toColor;
attribute vec4 seed;
uniform float time, mixAmount, birth, blast, scale, aspect, pointSize;
uniform vec2 offset, pointer, blastAt;
uniform float textTop, strength;
varying vec4 tint;
void main() {
  float m = smoothstep(0.0, 1.0, clamp(mixAmount * 1.5 - seed.w * 0.5, 0.0, 1.0));
  vec3 p = mix(fromPos, toPos, m);
  vec3 away = seed.xyz;
  p += away * sin(3.14159 * m) * (0.35 + seed.w * 0.9);
  p += 0.012 * sin(time * vec3(0.9, 1.1, 0.7) + seed.w * 40.0);
  float turn = 0.12 * sin(time * 0.45) + clamp(pointer.x, -1.0, 1.0) * 0.12;
  p.xz = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * p.xz;
  // The opening: everything flies out of one point, then falls into the logo.
  float out1 = 1.0 - pow(1.0 - clamp(birth / 0.4, 0.0, 1.0), 3.0);
  float back = smoothstep(0.0, 1.0, clamp((birth - 0.3 - seed.w * 0.2) / 0.5, 0.0, 1.0));
  p = mix(away * out1 * (0.3 + seed.w * seed.w * 5.0), p, back);
  float depth = 1.0 / (1.0 - p.z * 0.28);
  vec2 at = p.xy * depth * scale;
  at.x /= aspect;
  at += offset;
  // The points make way for the pointer, and a click throws them outwards.
  vec2 gap = (at - pointer) * vec2(aspect, 1.0);
  at += normalize(gap + 0.0001) * vec2(1.0 / aspect, 1.0) * 0.09 * exp(-dot(gap, gap) * 30.0);
  vec2 hit = (at - blastAt) * vec2(aspect, 1.0);
  float push = sin(3.14159 * sqrt(blast)) * (1.0 - blast) * exp(-dot(hit, hit) * 1.2);
  at += normalize(hit + 0.0001) * vec2(1.0 / aspect, 1.0) * push * (0.3 + seed.w * 1.1);
  gl_Position = vec4(at, 0.0, 1.0);
  gl_PointSize = pointSize * depth * (0.6 + seed.w * 0.9);
  tint = vec4(mix(fromColor, toColor, m), (0.55 + 0.45 * seed.w) * min(birth * 8.0, 1.0) * strength);
  // On a phone the text is under the picture: points that fly into it fade.
  tint.a *= mix(1.0, smoothstep(textTop - 0.12, textTop + 0.04, at.y), smoothstep(0.45, 0.9, birth));
}`;

const FRAGMENT = `
precision mediump float;
varying vec4 tint;
void main() {
  float edge = smoothstep(0.5, 0.2, length(gl_PointCoord - 0.5));
  float a = tint.a * edge;
  gl_FragColor = vec4(tint.rgb * a, a * 0.55);
}`;

function program(gl: WebGLRenderingContext): WebGLProgram | null {
  const linked = gl.createProgram();
  for (const [type, code] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    gl.attachShader(linked, shader);
  }
  gl.linkProgram(linked);
  return gl.getProgramParameter(linked, gl.LINK_STATUS) ? linked : null;
}

/** A direction on a ball for x, y, z, and a plain random number for w. */
function seeds(count: number): Float32Array {
  const values = new Float32Array(count * 4);
  for (let i = 0; i < count; i += 1) {
    const z = Math.random() * 2 - 1;
    const angle = Math.random() * Math.PI * 2;
    const ring = Math.sqrt(1 - z * z);
    values.set([Math.cos(angle) * ring, Math.sin(angle) * ring, z, Math.random()], i * 4);
  }
  return values;
}

/**
 * Draws the particles behind the welcome page. They burst out of one point, form the logo, and turn
 * into the next picture as the page scrolls. The hook marks the stage with `data-live` when it
 * draws; until then, or without WebGL, the plain logo image stays. With reduced motion there is no
 * burst or drift and pictures change without flying.
 */
export function useParticleStage(paused: boolean) {
  const ref = useRef<HTMLCanvasElement>(null);
  const pausedRef = useRef(paused);
  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    const canvas = ref.current;
    const stage = canvas?.closest<HTMLElement>("[data-stage]");
    const logo = stage?.querySelector<HTMLImageElement>("[data-stage-logo]");
    const gl = canvas?.getContext("webgl", { alpha: true, antialias: false });
    if (!canvas || !stage || !logo || !gl) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const abort = new AbortController();
    const { signal } = abort;
    let frame = 0;
    let stopWaiting = () => {};
    let resize: ResizeObserver | undefined;
    let sight: IntersectionObserver | undefined;

    const start = () => {
      const count = window.innerWidth < PHONE ? 8000 : 18000;
      const shapes = buildShapes(logo, count);
      const shader = program(gl);
      if (signal.aborted || !shapes || !shader) return;
      gl.useProgram(shader);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      const upload = (data: Float32Array) => {
        const buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        return buffer;
      };
      const attribute = (name: string, size: number, stride: number, offset: number) => {
        const place = gl.getAttribLocation(shader, name);
        gl.enableVertexAttribArray(place);
        gl.vertexAttribPointer(place, size, gl.FLOAT, false, stride * 4, offset * 4);
      };
      const buffers = shapes.map(upload);
      upload(seeds(count));
      attribute("seed", 4, 4, 0);
      const bind = (buffer: WebGLBuffer | null, prefix: string) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        attribute(`${prefix}Pos`, 3, FLOATS_PER_POINT, 0);
        attribute(`${prefix}Color`, 3, FLOATS_PER_POINT, 3);
      };
      const names = [
        "time",
        "mixAmount",
        "birth",
        "blast",
        "scale",
        "aspect",
        "pointSize",
      ] as const;
      const uniform = Object.fromEntries(
        [...names, "textTop", "strength", "offset", "pointer", "blastAt"].map((n) => [
          n,
          gl.getUniformLocation(shader, n),
        ]),
      );

      let bound = -1;
      let drawn = count;
      let pace = 0.016;
      let last = 0;
      let time = 0;
      let birth = still ? 1 : 0;
      let blast = 1;
      let position = 0;
      let visible = true;
      let pointer = FAR;
      let blastAt = [0, 0];

      const scrolled = () => {
        const box = stage.getBoundingClientRect();
        const range = box.height - window.innerHeight;
        return range > 0 ? (-box.top / range) * (shapes.length - 1) : 0;
      };

      const draw = (now: number) => {
        frame = 0;
        const step = Math.min(Math.max((now - last) / 1000, 0), 0.05);
        last = now;
        // The points are in random order, so a shorter list is the same picture, only thinner.
        pace += (step - pace) * 0.04;
        if (pace > SLOW_FRAME_SECONDS && drawn > count / 4) {
          drawn = Math.floor(drawn / 2);
          pace = 0.016;
        }
        if (!still && !pausedRef.current) time += step;
        birth = Math.min(birth + step / BIRTH_SECONDS, 1);
        blast = Math.min(blast + step / BLAST_SECONDS, 1);
        position += still
          ? scrolled() - position
          : (scrolled() - position) * (1 - Math.exp(-9 * step));

        const { from, mix } = morphAt(position, shapes.length);
        if (from !== bound) {
          bind(buffers[from], "from");
          bind(buffers[from + 1], "to");
          bound = from;
        }
        const aspect = canvas.width / canvas.height;
        const phone = canvas.clientWidth < PHONE;
        // On the first screen the picture is in the middle; then it moves aside for the text.
        const aside = Math.min(Math.max(position, 0), 1);
        const small = Math.min(aspect * 0.8, 0.5) * (0.72 + aside * 0.28);
        gl.uniform1f(uniform.time, time);
        gl.uniform1f(uniform.mixAmount, still ? Math.round(mix) : mix);
        gl.uniform1f(uniform.birth, birth);
        gl.uniform1f(uniform.blast, blast);
        gl.uniform1f(uniform.aspect, aspect);
        gl.uniform1f(uniform.scale, phone ? small : 0.46 + aside * 0.2);
        gl.uniform1f(uniform.pointSize, (canvas.height / 900) * (phone ? 3.4 : 4.2));
        gl.uniform2f(uniform.offset, phone ? 0 : aside * 0.44, phone ? 0.36 : 0.3 * (1 - aside));
        // On a phone the text scrolls over the picture, so the picture steps back between two screens.
        const between = Math.abs(position - Math.round(position));
        const back = phone ? Math.min(Math.max((between - 0.1) / 0.15, 0), 1) : 0;
        gl.uniform1f(uniform.strength, 1 - back * 0.85);
        gl.uniform1f(uniform.textTop, phone ? -0.1 : -9);
        gl.uniform2fv(uniform.pointer, pointer);
        gl.uniform2fv(uniform.blastAt, blastAt);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.POINTS, 0, drawn);
        const settled = birth === 1 && blast === 1 && Math.abs(scrolled() - position) < 0.001;
        if (visible && !(settled && (still || pausedRef.current))) request();
      };
      const request = () => {
        if (!frame) frame = requestAnimationFrame(draw);
      };
      const wake = () => {
        if (!frame) last = performance.now();
        request();
      };
      const place = (event: PointerEvent) => {
        const box = canvas.getBoundingClientRect();
        const x = ((event.clientX - box.left) / box.width) * 2 - 1;
        return [x, 1 - ((event.clientY - box.top) / box.height) * 2];
      };

      resize = new ResizeObserver(() => {
        const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
        canvas.width = Math.round(canvas.clientWidth * ratio);
        canvas.height = Math.round(canvas.clientHeight * ratio);
        gl.viewport(0, 0, canvas.width, canvas.height);
        wake();
      });
      resize.observe(canvas);
      sight = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        if (visible) wake();
      });
      sight.observe(stage);
      window.addEventListener("scroll", wake, { signal, passive: true });
      stage.addEventListener("wake", wake, { signal });
      if (!still) {
        stage.addEventListener(
          "pointermove",
          (event) => {
            if (event.pointerType === "mouse") pointer = place(event);
            wake();
          },
          { signal },
        );
        stage.addEventListener("pointerleave", () => (pointer = FAR), { signal });
        stage.addEventListener(
          "click",
          (event) => {
            if ((event.target as Element).closest("a, button")) return;
            blastAt = place(event as PointerEvent);
            blast = 0;
            wake();
          },
          { signal },
        );
      }
      canvas.addEventListener(
        "webglcontextlost",
        () => {
          cancelAnimationFrame(frame);
          delete stage.dataset.live;
        },
        { signal },
      );
      position = scrolled();
      stage.dataset.live = "true";
      wake();
    };

    const begin = () => (stopWaiting = afterIntro(start));
    if (logo.complete && logo.naturalWidth > 0) begin();
    else logo.addEventListener("load", begin, { signal, once: true });

    return () => {
      abort.abort();
      stopWaiting();
      resize?.disconnect();
      sight?.disconnect();
      cancelAnimationFrame(frame);
      delete stage.dataset.live;
    };
  }, []);

  // Playing again needs one frame to restart the loop.
  useEffect(() => {
    if (!paused) ref.current?.closest("[data-stage]")?.dispatchEvent(new Event("wake"));
  }, [paused]);
  return ref;
}
