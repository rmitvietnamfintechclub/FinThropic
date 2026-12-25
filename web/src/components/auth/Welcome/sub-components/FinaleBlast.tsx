"use client";

import { useSeen } from "../hooks/useSeen.hook";
import { Blast } from "./Rays";

/** One more blast, once, just before the closing letters land. */
export function FinaleBlast() {
  const { ref, seen } = useSeen<HTMLDivElement>();
  return (
    <div className="finale-blast absolute inset-0 overflow-clip [--blast-y:44%]">
      {seen ? <Blast /> : null}
      <div ref={ref} className="absolute bottom-[32%] h-px w-px" />
    </div>
  );
}
