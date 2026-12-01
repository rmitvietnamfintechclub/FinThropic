"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";

// State and effects of the welcome package. No JSX.

/** Calls `onReady` once the logo intro (common/ui/IntroSplash) has finished or was skipped. */
function afterIntro(onReady: () => void): () => void {
  const playing = () =>
    document.documentElement.dataset.intro === "play" &&
    document.querySelector('[data-testid="intro-splash"][data-phase="on"]') !== null;
  if (!playing()) {
    onReady();
    return () => {};
  }
  const observer = new MutationObserver(() => {
    if (playing()) return;
    observer.disconnect();
    onReady();
  });
  observer.observe(document.body, { subtree: true, childList: true, attributes: true });
  return () => observer.disconnect();
}

/** Sets `data-shown` once the element scrolls into view; the CSS module does the motion. */
export function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let observer: IntersectionObserver | undefined;
    const stopWaiting = afterIntro(() => {
      observer = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        element.dataset.shown = "true";
        observer?.disconnect();
      });
      observer.observe(element);
    });
    return () => {
      stopWaiting();
      observer?.disconnect();
    };
  }, []);
  return ref;
}

/**
 * The welcome page lives at "/" only: it has no in-page links, and a "#..." left over from an old
 * bookmark or tab is dropped from the address without adding a history entry.
 */
export function useCleanAddress() {
  useEffect(() => {
    const clean = () => {
      const { pathname, search, hash, href } = window.location;
      if (hash || href.endsWith("#")) {
        window.history.replaceState(window.history.state, "", pathname + search);
      }
    };
    clean();
    window.addEventListener("hashchange", clean);
    return () => window.removeEventListener("hashchange", clean);
  }, []);
}

/** "9:41am, 1 December 2026" in the visitor's own time zone. */
export function formatClock(date: Date): string {
  const hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, "0");
  const month = date.toLocaleString("en-GB", { month: "long" });
  const time = `${hours % 12 || 12}:${minutes}${hours < 12 ? "am" : "pm"}`;
  return `${time}, ${date.getDate()} ${month} ${date.getFullYear()}`;
}

function everySecond(onTick: () => void) {
  const timer = window.setInterval(onTick, 1000);
  return () => window.clearInterval(timer);
}

/** Empty on the server, so the prerendered page never shows a wrong time. */
export function useClock(): string {
  return useSyncExternalStore(
    everySecond,
    () => formatClock(new Date()),
    () => "",
  );
}

const BRUSH_RADIUS = 143;
const DECAY = 0.016;
const FADE_FRAMES = 120;
const MAX_STEPS = 60;
const GOLD = "#e4b550";

/**
 * The "liquid" reveal: moving the pointer over the hero paints a gold layer, with the logo in
 * white, along a soft brush trail that fades away. The layer lines up with `[data-hero-logo]`.
 */
export function useLiquidReveal() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const host = canvas?.parentElement;
    const logo = host?.querySelector<HTMLImageElement>("[data-hero-logo]");
    if (!canvas || !host || !logo) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const context = canvas.getContext("2d");
    // `trail` remembers where the brush has been (alpha only); `silhouette` is the white logo.
    const trail = document.createElement("canvas");
    const silhouette = document.createElement("canvas");
    const trailContext = trail.getContext("2d");
    const silhouetteContext = silhouette.getContext("2d");
    if (!context || !trailContext || !silhouetteContext) return;

    let scale = 1;
    let radius = BRUSH_RADIUS;
    let points: [number, number][] = [];
    let last: [number, number] | null = null;
    let idle = 0;
    let frame = 0;

    const build = () => {
      const box = host.getBoundingClientRect();
      scale = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = trail.width = Math.round(box.width * scale);
      canvas.height = trail.height = Math.round(box.height * scale);
      radius = BRUSH_RADIUS * scale;
      if (!logo.complete || logo.naturalWidth === 0) return;
      silhouette.width = logo.naturalWidth;
      silhouette.height = logo.naturalHeight;
      silhouetteContext.drawImage(logo, 0, 0);
      silhouetteContext.globalCompositeOperation = "source-in";
      silhouetteContext.fillStyle = "#ffffff";
      silhouetteContext.fillRect(0, 0, silhouette.width, silhouette.height);
    };

    const stamp = (x: number, y: number) => {
      const gradient = trailContext.createRadialGradient(x, y, 0, x, y, radius);
      gradient.addColorStop(0, "rgba(255,255,255,1)");
      gradient.addColorStop(0.55, "rgba(255,255,255,0.82)");
      gradient.addColorStop(1, "rgba(255,255,255,0)");
      trailContext.globalCompositeOperation = "source-over";
      trailContext.fillStyle = gradient;
      trailContext.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    };

    // The logo floats, so the gold layer and its white copy are redrawn every frame at the logo's
    // current place, then cut to the shape of the trail. Nothing stale is left behind.
    const paint = () => {
      const box = host.getBoundingClientRect();
      const mark = logo.getBoundingClientRect();
      context.globalCompositeOperation = "source-over";
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = GOLD;
      context.fillRect(0, 0, canvas.width, canvas.height);
      if (silhouette.width > 0 && mark.width > 0) {
        context.drawImage(
          silhouette,
          (mark.left - box.left) * scale,
          (mark.top - box.top) * scale,
          mark.width * scale,
          mark.height * scale,
        );
      }
      context.globalCompositeOperation = "destination-in";
      context.drawImage(trail, 0, 0);
    };

    // The loop runs only while there is a trail to fade, so an idle page costs nothing.
    const tick = () => {
      const drawing = points.length > 0;
      idle = drawing ? 0 : idle + 1;
      trailContext.globalCompositeOperation = "destination-out";
      trailContext.fillStyle = `rgba(0,0,0,${drawing ? DECAY : Math.min(DECAY + idle * 0.004, 0.5)})`;
      trailContext.fillRect(0, 0, trail.width, trail.height);
      for (const [x, y] of points) stamp(x, y);
      points = [];
      if (idle >= FADE_FRAMES) {
        trailContext.clearRect(0, 0, trail.width, trail.height);
        context.clearRect(0, 0, canvas.width, canvas.height);
        frame = 0;
        return;
      }
      paint();
      frame = requestAnimationFrame(tick);
    };

    const onMove = (event: PointerEvent) => {
      const box = host.getBoundingClientRect();
      const x = (event.clientX - box.left) * scale;
      const y = (event.clientY - box.top) * scale;
      if (x < -radius || y < -radius || x > canvas.width + radius || y > canvas.height + radius) {
        last = null;
        return;
      }
      const [fromX, fromY] = last ?? [x, y];
      const distance = Math.hypot(x - fromX, y - fromY);
      const spacing = Math.max(radius * 0.3, 1);
      const steps = Math.max(1, Math.min(Math.ceil(distance / spacing), MAX_STEPS));
      for (let i = 1; i <= steps; i += 1) {
        points.push([fromX + ((x - fromX) * i) / steps, fromY + ((y - fromY) * i) / steps]);
      }
      last = [x, y];
      if (!frame) frame = requestAnimationFrame(tick);
    };

    const resize = new ResizeObserver(build);
    resize.observe(host);
    logo.addEventListener("load", build);
    window.addEventListener("pointermove", onMove);
    build();
    return () => {
      resize.disconnect();
      logo.removeEventListener("load", build);
      window.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(frame);
    };
  }, []);
  return ref;
}
