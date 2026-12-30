import type { CitationContextDto } from "@/contracts/citations.dto";
import { useShowHighlight } from "../hooks/useShowHighlight.hook";
import { splitPassage, type Piece } from "../passageBlocks";

/**
 * Not drawn and not copied: a screen reader does not say where a <mark> starts and ends. It is placed
 * against the nearest `relative` box, so a table needs one or the words widen the whole panel.
 */
const SPOKEN = "sr-only select-none";

function Pieces({ pieces }: { pieces: Piece[] }) {
  return pieces.map(({ text, cited, first, last }, index) =>
    cited ? (
      <span key={index}>
        {first ? <span className={SPOKEN}>Start of the cited passage. </span> : null}
        <mark className="rounded-xs bg-brand-gold/35 box-decoration-clone py-0.5 text-ink">
          {text}
        </mark>
        {last ? <span className={SPOKEN}> End of the cited passage.</span> : null}
      </span>
    ) : (
      <span key={index}>{text}</span>
    ),
  );
}

/**
 * The cited passage, highlighted in the text around it (#409), or alone when the server sent no
 * context. Table rows are shown as a table (#456).
 */
export function SourceText({
  passage,
  context,
}: {
  passage: string;
  context?: CitationContextDto;
}) {
  const quote = useShowHighlight();
  const blocks = context
    ? splitPassage(context.text, { start: context.passageStart, end: context.passageEnd })
    : splitPassage(passage);

  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="text-sm text-ink-muted">
        {context ? "Cited passage, highlighted in the text around it" : "Cited passage"}
      </figcaption>
      <blockquote
        ref={quote}
        className={`relative rounded-2xl border border-neutral-200 p-4 text-[0.9375rem] leading-7 [overflow-wrap:anywhere] whitespace-pre-wrap ${context ? "text-ink-muted" : ""}`}
      >
        {blocks.map((block, index) =>
          block.type === "text" ? (
            <Pieces key={index} pieces={block.pieces} />
          ) : (
            <div
              key={index}
              role="region"
              aria-label="Table in the source"
              tabIndex={0}
              className="relative scroll-cue-x my-2 overflow-x-auto rounded-xl border border-neutral-200 whitespace-normal focus-visible:outline-2 focus-visible:outline-ink"
            >
              <table className="w-max min-w-full border-collapse text-sm leading-6">
                <tbody>
                  {block.rows.map((cells, row) => (
                    <tr key={row} className="border-b border-neutral-200 last:border-b-0">
                      {cells.map((cell, column) => (
                        <td key={column} className="max-w-80 min-w-24 px-3 py-2 align-top">
                          <Pieces pieces={cell} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ),
        )}
      </blockquote>
    </figure>
  );
}
