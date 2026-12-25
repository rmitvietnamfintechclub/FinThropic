"use client";

import { useEffect, useRef } from "react";
import { useMotion } from "../hooks/useMotion.hook";
import { Letters } from "./Letters";

const GLYPHS = "ăâđêôơưếộỏạữỹ?";
// For the slots of thin letters, where a wide one would run into its neighbour.
const THIN_GLYPHS = "íìỉịĩ";
const TICK_MS = 45;

/** Text that starts as jumbled Vietnamese letters and locks into place, left to right. */
export function Decode({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const box = ref.current;
    if (!box || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const letters = [...box.querySelectorAll<HTMLElement>(".letter")];
    let timer = 0;
    const finish = () => {
      window.clearInterval(timer);
      for (const letter of letters) delete letter.dataset.glyph;
    };
    const observer = new IntersectionObserver(([entry]) => {
      finish();
      if (!entry.isIntersecting || useMotion.getState().paused) return;
      let tick = 0;
      timer = window.setInterval(() => {
        tick++;
        letters.forEach((letter, i) => {
          if (tick > 8 + i) delete letter.dataset.glyph;
          else {
            const set = /[ijlrtI]/.test(letter.textContent ?? "") ? THIN_GLYPHS : GLYPHS;
            letter.dataset.glyph = set[(i * 7 + tick * 3) % set.length];
          }
        });
        if (tick > 8 + letters.length) finish();
      }, TICK_MS);
    });
    observer.observe(box);
    return () => {
      observer.disconnect();
      finish();
    };
  }, []);
  return (
    <span ref={ref}>
      <Letters text={text} />
    </span>
  );
}
