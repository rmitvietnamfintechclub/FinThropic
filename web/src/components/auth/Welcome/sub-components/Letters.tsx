import type { CSSProperties } from "react";
import "./styles/letters.css";

// A fixed scatter from -1 to 1, the same on the server and in the browser.
const scatter = (seed: number) => {
  const value = Math.sin(seed * 127.1) * 43758.5453;
  return ((value - Math.floor(value)) * 2 - 1).toFixed(3);
};

/**
 * Text cut into letters that letters.css can throw about. `--d` runs from -1 (first letter) to 1
 * (last); `--x`, `--y` and `--r` are scatter. Screen readers get the plain sentence.
 */
export function Letters({ text, className }: { text: string; className?: string }) {
  const last = Math.max(1, text.length - 1);
  const words = text.split(" ");
  return (
    <span className={className}>
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        {words.map((word, w) => {
          const start = words.slice(0, w).join(" ").length + (w > 0 ? 1 : 0);
          return (
            <span key={w}>
              {w > 0 ? " " : null}
              <span className="inline-block whitespace-nowrap">
                {[...word].map((letter, l) => {
                  const i = start + l;
                  const style = {
                    "--i": i,
                    "--d": ((i / last) * 2 - 1).toFixed(3),
                    "--x": scatter(i + 1),
                    "--y": scatter(i + 41),
                    "--r": scatter(i + 83),
                  } as CSSProperties;
                  return (
                    <span key={l} className="letter" style={style}>
                      {letter}
                    </span>
                  );
                })}
              </span>
            </span>
          );
        })}
      </span>
    </span>
  );
}
