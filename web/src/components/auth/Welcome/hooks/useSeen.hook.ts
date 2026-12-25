"use client";

import { useEffect, useRef, useState } from "react";

/** True from the first time `threshold` of the element (0 to 1) is on screen. */
export function useSeen<T extends HTMLElement>(threshold = 0) {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setSeen(true);
        observer.disconnect();
      },
      { threshold },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [threshold]);
  return { ref, seen };
}
