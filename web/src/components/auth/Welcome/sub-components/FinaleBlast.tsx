"use client";

import { useSeen } from "../hooks/useSeen.hook";
import { Blast } from "./Rays";

/** One blast, once, just before the closing letters land. */
export function FinaleBlast() {
  const { ref, seen } = useSeen<HTMLDivElement>();
  return (
    <div className="finale-blast absolute inset-0 overflow-clip">
      {seen ? <Blast /> : null}
      <div ref={ref} className="absolute top-[68%] h-px w-px" />
    </div>
  );
}
