import { FileSpreadsheet, FileText, Lock, type LucideIcon } from "lucide-react";
import type { CitationPlaceDto } from "@/contracts/citations.dto";
import { splitPassage } from "../passageBlocks";
import type { useCitationViewer } from "../hooks/useCitationViewer.hook";

const KINDS: Record<CitationPlaceDto["type"], { name: string; icon: LucideIcon }> = {
  pdf: { name: "PDF", icon: FileText },
  docx: { name: "Word document", icon: FileText },
  xlsx: { name: "Excel workbook", icon: FileSpreadsheet },
  csv: { name: "CSV file", icon: FileSpreadsheet },
};

function describePlace(place: CitationPlaceDto): string {
  if (place.type === "pdf") return `Page ${place.page}`;
  if (place.type === "docx") return `Section ${place.section}`;
  if (place.type === "xlsx") return `Sheet ${place.sheet}, row ${place.row}`;
  return `Row ${place.row}`;
}

/** The passage as stored, with its table rows shown as a table (#456). */
function Passage({ text }: { text: string }) {
  return splitPassage(text).map((block, index) =>
    block.type === "text" ? (
      <span key={index}>{block.text}</span>
    ) : (
      <div
        key={index}
        role="region"
        aria-label="Table in the source"
        tabIndex={0}
        className="scroll-cue-x my-2 overflow-x-auto rounded-xl border border-neutral-200 whitespace-normal focus-visible:outline-2 focus-visible:outline-ink"
      >
        <table className="w-max min-w-full border-collapse text-sm leading-6">
          <tbody>
            {block.rows.map((cells, row) => (
              <tr key={row} className="border-b border-neutral-200 last:border-b-0">
                {cells.map((cell, column) => (
                  <td key={column} className="max-w-80 min-w-24 px-3 py-2 align-top">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ),
  );
}

export function SourceContent({ viewer }: { viewer: ReturnType<typeof useCitationViewer> }) {
  if (viewer.status === "loading") {
    return (
      <p role="status" className="text-sm text-ink-muted">
        Opening the source…
      </p>
    );
  }
  if (viewer.unsupported) {
    return <p className="text-sm">Viewing sources isn&apos;t available yet.</p>;
  }
  if (viewer.status === "failed" || !viewer.source) {
    return (
      <div className="flex flex-col items-start gap-3 text-sm">
        <p role="alert">We could not open this source. Try again.</p>
        <button
          type="button"
          onClick={viewer.retry}
          className="min-h-11 cursor-pointer rounded-full border border-neutral-500 px-4 font-medium focus-visible:outline-2 focus-visible:outline-ink"
        >
          Try again
        </button>
      </div>
    );
  }
  // Refused or deleted: nothing about the document is shown, not even its name.
  if (!viewer.source.available) {
    return (
      <div role="alert" className="flex gap-3 rounded-2xl border border-neutral-300 p-4">
        <Lock aria-hidden className="mt-0.5 size-5 flex-none text-ink-muted" />
        <div className="flex flex-col gap-1 text-sm leading-6">
          <p className="font-medium">Access unavailable</p>
          <p className="text-ink-muted">
            This source is not available to you. Contact a club administrator if you think this is a
            mistake.
          </p>
        </div>
      </div>
    );
  }

  const { documentName, place, passage } = viewer.source;
  const { name, icon: Icon } = KINDS[place.type];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-3 rounded-2xl bg-brand-gold p-4 text-on-gold">
        <Icon aria-hidden className="mt-0.5 size-5 flex-none" />
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="font-semibold [overflow-wrap:anywhere]">{documentName}</p>
          <p className="text-sm [overflow-wrap:anywhere]">
            {name}. {describePlace(place)}
          </p>
        </div>
      </div>
      <figure className="flex flex-col gap-2">
        <figcaption className="text-sm text-ink-muted">Cited passage</figcaption>
        <blockquote className="rounded-2xl border border-neutral-200 p-4 text-[0.9375rem] leading-7 [overflow-wrap:anywhere] whitespace-pre-wrap">
          <Passage text={passage} />
        </blockquote>
      </figure>
    </div>
  );
}
