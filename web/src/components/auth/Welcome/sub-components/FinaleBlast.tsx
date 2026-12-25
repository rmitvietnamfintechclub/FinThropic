"use client";

import { useEffect, useRef, useState } from "react";
import { Blast } from "./Rays";

/** One more blast, once, just before the closing letters land. */
export function FinaleBlast() {
  const ref = useRef<HTMLDivElement>(null);
  const [landed, setLanded] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setLanded(true);
      observer.disconnect();
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="finale-blast absolute inset-0 overflow-clip [--blast-y:44%]">
      {landed ? <Blast /> : null}
      <div ref={ref} className="absolute bottom-[32%] h-px w-px" />
    </div>
  );
}
