"use client";

import { useEffect, useRef } from "react";
import { whenLinked } from "@/common/ui/whenLinked";
import { useMotion } from "../hooks/useMotion.hook";

const VERTEX = `#version 300 es
in vec2 aPosition;
void main() { gl_Position = vec4(aPosition, 0.0, 1.0); }
`;

// The mark as a solid: six balls on six arms that melt into each other, ray-marched as polished
// metal. The numbers were fitted to public/brand/finthropic-mark.png (92% of its area matches).
const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uResolution;
uniform vec2 uPointer;
uniform float uTime;
uniform float uProgress;
out vec4 outColor;

const int STEPS = 64;
const float FAR = 9.0;
// Where an arm starts: x, y, radius.
const vec3 ROOT[6] = vec3[6](
  vec3(0.026, 0.111, 0.160),
  vec3(-0.183, 0.095, 0.051),
  vec3(-0.253, 0.188, 0.040),
  vec3(-0.087, -0.027, 0.049),
  vec3(-0.200, -0.058, 0.126),
  vec3(-0.016, -0.101, 0.114)
);
// Where it ends: x, y, radius of the arm, radius of the ball.
const vec4 TIP[6] = vec4[6](
  vec4(-0.066, 0.690, 0.025, 0.206),
  vec4(-0.639, 0.408, 0.071, 0.196),
  vec4(0.790, 0.505, 0.147, 0.196),
  vec4(-0.787, -0.214, 0.067, 0.200),
  vec4(0.709, -0.054, 0.057, 0.162),
  vec4(-0.014, -0.646, 0.025, 0.228)
);

mat2 turn(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float phase(float a, float b) { return smoothstep(a, b, uProgress); }

float gForm;

// Exact distance to a cone with round ends (Inigo Quilez, iquilezles.org/articles/distfunctions).
// A radius simply mixed along the arm has a kink at both ends, which showed as a crease.
float roundCone(vec3 p, vec3 a, vec3 b, float r1, float r2) {
  vec3 ba = b - a, pa = p - a;
  float l2 = dot(ba, ba), rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1.0 / l2;
  float y = dot(pa, ba), z = y - l2;
  vec3 across = pa * l2 - ba * y;
  float x2 = dot(across, across), y2 = y * y * l2, z2 = z * z * l2;
  float k = sign(rr) * rr * rr * x2;
  if (sign(z) * a2 * z2 > k) return sqrt(x2 + z2) * il2 - r2;
  if (sign(y) * a2 * y2 < k) return sqrt(x2 + y2) * il2 - r1;
  return (sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
}

// x: distance to the metal. y: how blue it is, 0 to 1.
// Every part is added into one soft union at once: melting them in turn left a crease in the middle.
vec2 map(vec3 p) {
  // Softer in the middle, where all the arms meet.
  float k = mix(7.0, mix(15.0, 26.0, smoothstep(0.05, 0.5, length(p.xy))), gForm);
  float all = 0.0, blue = 0.0, gold = 0.0;
  for (int i = 0; i < 6; i++) {
    float size = max(gForm, 0.05);
    vec2 root = ROOT[i].xy * size;
    vec2 tip = TIP[i].xy * size;
    float thick = TIP[i].z + (ROOT[i].z - TIP[i].z) * size;
    float arm = roundCone(p, vec3(root, 0.0), vec3(tip, 0.0), thick, TIP[i].z);
    float ball = length(vec3(p.xy - tip, p.z)) - TIP[i].w;
    all += exp(-k * arm) + exp(-k * ball);
    float share = exp(-11.0 * min(arm, ball));
    if (i < 4) gold += share; else blue += share;
  }
  float d = -log(all + 1e-9) / k;
  // The drop holds its size until the arms are well out of it.
  float drop = length(p) - 0.62 + 0.75 * smoothstep(0.25, 1.0, gForm);
  float h = max(0.2 - abs(d - drop), 0.0) / 0.2;
  d = min(d + 0.35 * (1.0 - smoothstep(0.0, 0.3, gForm)), drop) - h * h * 0.05 * (1.0 - gForm);
  float wave = sin(p.x * 3.1 + uTime * 1.3) * sin(p.y * 2.7 - uTime) * sin(p.z * 2.9 + uTime * 0.8);
  return vec2(d + wave * mix(0.04, 0.003, gForm), blue / (blue + gold + 1e-9));
}

vec3 normalAt(vec3 p) {
  vec2 e = vec2(0.003, -0.003);
  return normalize(e.xyy * map(p + e.xyy).x + e.yyx * map(p + e.yyx).x +
                   e.yxy * map(p + e.yxy).x + e.xxx * map(p + e.xxx).x);
}

// A photo studio: a big soft lamp up left, a bright warm room behind the reader, a thin lamp right.
vec3 studio(vec3 d) {
  vec3 light = mix(vec3(0.16, 0.12, 0.1), vec3(0.66, 0.6, 0.54), smoothstep(-0.6, 0.8, d.y));
  light += vec3(0.8, 0.76, 0.7) * smoothstep(-0.1, 1.0, d.z);
  light += 3.0 * smoothstep(0.66, 0.93, dot(d, normalize(vec3(-0.5, 0.75, 0.5))));
  light += 1.5 * smoothstep(0.16, 0.02, abs(d.x - 0.8)) * smoothstep(-0.7, 0.0, d.y);
  light *= 1.0 - 0.38 * smoothstep(0.55, 0.0, abs(d.y + 0.25));
  return light;
}

void main() {
  vec2 uv = (gl_FragCoord.xy * 2.0 - uResolution) / min(uResolution.x, uResolution.y);
  gForm = phase(0.38, 0.55);
  float grow = phase(0.2, 0.36);
  float dive = phase(0.86, 0.965);
  if (grow <= 0.001) { outColor = vec4(0.0); return; }

  // Faces the reader, turns once, faces the reader again, then the view dives in.
  float yaw = 6.28318 * phase(0.54, 0.81) + uPointer.x * 0.45 * (1.0 - dive) + sin(uTime * 0.6) * 0.1 * (1.0 - dive);
  float pitch = -uPointer.y * 0.3 * (1.0 - dive) + sin(uTime * 0.5) * 0.06 * (1.0 - dive);
  mat2 a = turn(yaw), b = turn(pitch);
  float near = uResolution.x < uResolution.y ? 2.55 : 2.85;
  // Into the top ball, until its gold fills the window.
  float away = mix(8.0, near, grow) - (near - 0.27) * dive;
  vec3 from = vec3(TIP[0].xy * smoothstep(0.0, 0.7, dive), away);
  vec3 ray = normalize(vec3(uv, -2.1));
  from.yz = b * from.yz; ray.yz = b * ray.yz;
  from.xz = a * from.xz; ray.xz = a * ray.xz;

  float pixel = 2.0 / (2.1 * min(uResolution.x, uResolution.y));
  float t = max(0.005, away - 1.25);
  float nearest = 1e3, nearestAt = t, hit = 0.0;
  for (int i = 0; i < STEPS; i++) {
    float d = map(from + ray * t).x;
    if (d / t < nearest) { nearest = d / t; nearestAt = t; }
    if (d < 0.0004 * t) { hit = 1.0; break; }
    t += d * 0.9;
    if (t > FAR) break;
  }

  // A ray that only just misses is shaded too, thinner: that smooths the outline.
  float cover = hit > 0.5 ? 1.0 : clamp(1.0 - nearest / (pixel * 1.5), 0.0, 1.0);
  vec3 color = vec3(0.0);
  if (cover > 0.0) {
    vec3 p = from + ray * (hit > 0.5 ? t : nearestAt);
    vec3 n = normalAt(p);
    vec3 r = reflect(ray, n);
    float open = clamp(map(p + n * 0.16).x / 0.16, 0.0, 1.0);
    // The lower and right arms are blue, and so is the far end of the upper right one.
    float side = max(map(p).y, smoothstep(0.2, 0.95, p.x)) * smoothstep(0.1, 0.5, gForm);
    // Back to the room, so the lamps stand still while the metal turns.
    r.xz = r.xz * a; r.yz = r.yz * b;
vec3 metal = mix(vec3(1.0, 0.67, 0.22), vec3(0.62, 0.36, 0.17), smoothstep(0.15, 0.5, side));
    metal = mix(metal, vec3(0.12, 0.24, 0.95), smoothstep(0.45, 0.85, side));
    float edge = pow(1.0 - max(0.0, dot(n, -ray)), 5.0);
    color = studio(r) * mix(metal, vec3(1.0), edge * 0.6) * mix(0.45, 1.0, open);
    color += metal * 0.1;
    color = (color * (2.51 * color + 0.03)) / (color * (2.43 * color + 0.59) + 0.14);
    color = pow(clamp(color, 0.0, 1.0), vec3(0.88));
  }
  // Blue-white air around it, as gold light over navy turns brown.
  float halo = exp(-max(nearest, 0.0) * 7.0) * 0.32 * (1.0 - cover) * (1.0 - dive);
  // A grain of noise hides the rings a slow fade shows on 8-bit screens.
  halo += halo > 0.0 ? (fract(sin(dot(gl_FragCoord.xy, vec2(12.99, 78.23))) * 43758.5) - 0.5) / 160.0 : 0.0;
  halo = max(halo, 0.0);
  float shown = smoothstep(0.0, 0.25, grow);
  outColor = vec4(color * cover + vec3(0.42, 0.52, 1.0) * halo, max(cover, halo)) * shown;
}
`;

/**
 * The FinThropic mark in liquid gold and blue metal. How far the reader has scrolled through the
 * nearest `.fly` decides what it does: a drop grows, reaches out into the mark, turns once,
 * and the view dives into it. Nothing is drawn under reduced motion, or where `.fly` is not pinned.
 */
export function MoltenMark() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const track = canvas?.closest<HTMLElement>(".fly");
    if (!canvas || !track || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
      return;
    const gl = canvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
    });
    // Without the logo there is nothing to scroll through (.fly[data-flat] in welcome.css).
    const flatten = () => {
      track.dataset.flat = "";
      return undefined;
    };
    if (!gl) return flatten();
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, FRAGMENT],
    ] as const) {
      const shader = gl.createShader(type);
      if (!shader) return;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);

    return whenLinked(gl, [program], () => {
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return flatten();
      const at = (name: string) => gl.getUniformLocation(program, name);
      const uniforms = {
        resolution: at("uResolution"),
        pointer: at("uPointer"),
        time: at("uTime"),
        progress: at("uProgress"),
      };
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const position = gl.getAttribLocation(program, "aPosition");
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
      gl.useProgram(program);

      let raf = 0;
      let visible = false;
      let stopped = false;
      let last = 0;
      let time = 0;
      let scale = Math.min(Math.max(window.devicePixelRatio || 1, 1.4), 1.75);
      let slow = 0;
      const pointer = { x: 0, y: 0, tx: 0, ty: 0 };

      const frame = (now: number) => {
        raf = 0;
        if (!visible || stopped) return;
        const gap = last ? now - last : 16;
        last = now;
        // Starts above the screen's own sharpness; a weak graphics card gets fewer pixels.
        slow = gap > 24 && gap < 200 ? slow + 1 : Math.max(0, slow - 1);
        if (slow > 12 && scale > 0.4) {
          scale *= 0.75;
          slow = 0;
        }
        if (!useMotion.getState().paused) time += Math.min(gap, 50) / 1000;
        pointer.x += (pointer.tx - pointer.x) * 0.07;
        pointer.y += (pointer.ty - pointer.y) * 0.07;
        const width = Math.round(canvas.clientWidth * scale);
        const height = Math.round(canvas.clientHeight * scale);
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        const box = track.getBoundingClientRect();
        const travel = box.height - window.innerHeight;
        const progress = travel > 10 ? Math.min(1, Math.max(0, -box.top / travel)) : 0;
        gl.viewport(0, 0, width, height);
        gl.uniform2f(uniforms.resolution, width, height);
        gl.uniform2f(uniforms.pointer, pointer.x, pointer.y);
        gl.uniform1f(uniforms.time, time);
        gl.uniform1f(uniforms.progress, progress);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        raf = requestAnimationFrame(frame);
      };
      const wake = () => {
        last = 0;
        if (!raf) raf = requestAnimationFrame(frame);
      };
      const onMove = (event: PointerEvent) => {
        if (event.pointerType !== "mouse") return;
        pointer.tx = (event.clientX / window.innerWidth) * 2 - 1;
        pointer.ty = 1 - (event.clientY / window.innerHeight) * 2;
      };
      const observer = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        if (visible) wake();
      });
      observer.observe(canvas);
      window.addEventListener("pointermove", onMove, { passive: true });

      return () => {
        stopped = true;
        cancelAnimationFrame(raf);
        observer.disconnect();
        window.removeEventListener("pointermove", onMove);
        gl.deleteBuffer(buffer);
        gl.deleteProgram(program);
      };
    });
  }, []);
  return <canvas ref={ref} aria-hidden className="absolute inset-0 size-full" />;
}
