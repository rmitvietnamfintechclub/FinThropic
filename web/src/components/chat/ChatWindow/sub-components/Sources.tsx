import { ChevronDown, FileText } from "lucide-react";
import { useId, useState } from "react";
import type { ChatCitationDto } from "@/contracts/chat.dto";
import { citationPlace } from "../citationPlace";

/** Up to this many documents show open under the answer; more fold under one line. */
const OPEN_UP_TO = 3;

const FOCUS =
  "outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2";

/** The file name without its type, so the PDF and the Word copy of one document share a line. */
const titleOf = (documentName: string) =>
  documentName.replace(/\.(pdf|docx?|xlsx?|csv|pptx?|txt|md)$/i, "");

function byDocument(citations: readonly ChatCitationDto[]) {
  const groups = new Map<string, ChatCitationDto[]>();
  for (const citation of citations) {
    const title = titleOf(citation.documentName);
    groups.set(title, [...(groups.get(title) ?? []), citation]);
  }
  return [...groups];
}

/**
 * The sources of one answer, one line per document with a button per place in it. Many documents
 * fold under "N sources", so the answer stays the first thing to read.
 */
export function Sources({
  citations,
  openNumber,
  onCite,
}: {
  citations: readonly ChatCitationDto[];
  openNumber?: number;
  onCite: (citation: ChatCitationDto) => void;
}) {
  const groups = byDocument(citations);
  const [open, setOpen] = useState(groups.length <= OPEN_UP_TO);
  const listId = useId();
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen(!open)}
        className={`flex min-h-11 cursor-pointer items-center gap-1.5 self-start rounded-full px-2 text-sm font-medium text-ink-muted hover:bg-neutral-100 hover:text-ink ${FOCUS}`}
      >
        <FileText aria-hidden className="size-4" />
        {citations.length === 1 ? "1 source" : `${citations.length} sources`}
        <ChevronDown aria-hidden className={`size-4 ${open ? "rotate-180" : ""}`} />
      </button>
      {open ? (
        <ul id={listId} aria-label="Sources" className="flex flex-col gap-1">
          {groups.map(([title, places]) => (
            <li
              key={title}
              className="flex flex-wrap items-center gap-x-1 rounded-xl border border-neutral-300 pl-3 text-sm"
            >
              <span className="mr-1 min-w-0 py-2 font-medium [overflow-wrap:anywhere]">
                {title}
              </span>
              {places.map((citation) => {
                const place = citationPlace(citation);
                return (
                  <button
                    key={citation.number}
                    type="button"
                    onClick={() => onCite(citation)}
                    aria-expanded={openNumber === citation.number}
                    aria-label={`[${citation.number}] ${citation.documentName}${place ? `, ${place}` : ""}`}
                    title={place || citation.documentName}
                    // 44 px to press, a small pill to see. While its source is open it turns gold.
                    className={`group inline-flex min-h-11 max-w-full cursor-pointer items-center rounded-full ${FOCUS}`}
                  >
                    <span className="max-w-64 truncate rounded-full bg-neutral-100 px-2.5 py-1 text-xs text-ink-muted group-hover:bg-brand-navy group-hover:text-on-navy group-aria-expanded:bg-brand-gold group-aria-expanded:text-on-gold">
                      [{citation.number}]{place ? ` ${place}` : ""}
                    </span>
                  </button>
                );
              })}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
