"use client";

import type { CSSProperties, PointerEvent, ReactNode } from "react";
import { useSeen } from "../hooks/useSeen.hook";

/**
 * A card whose picture (`.tilt` inside it) leans towards the mouse, with a light on it.
 * `data-seen` is set once most of the card is on screen: cards.css starts its own effect then.
 */
export function TiltCard({
  children,
  className,
  style,
}: {
  children: ReactNode;
  className: string;
  style: CSSProperties;
}) {
  const { ref, seen } = useSeen<HTMLElement>(0.6);
  const move = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType !== "mouse") return;
    const card = event.currentTarget;
    const box = card.getBoundingClientRect();
    card.style.setProperty("--px", ((event.clientX - box.left) / box.width - 0.5).toFixed(3));
    card.style.setProperty("--py", ((event.clientY - box.top) / box.height - 0.5).toFixed(3));
  };
  const rest = (event: PointerEvent<HTMLElement>) => {
    event.currentTarget.style.removeProperty("--px");
    event.currentTarget.style.removeProperty("--py");
  };
  return (
    <article
      ref={ref}
      data-seen={seen ? "" : undefined}
      className={className}
      style={style}
      onPointerMove={move}
      onPointerLeave={rest}
    >
      {children}
    </article>
  );
}
