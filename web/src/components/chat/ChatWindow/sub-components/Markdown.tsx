import type { ReactNode } from "react";

// A SMALL STAND-IN for the safe Markdown renderer of PBI-011 (#90 trials one). It knows
// paragraphs, headings, lists, tables, bold, inline code and the [n] citation markers. It only
// builds React elements: text from a model is never read as HTML, and links stay plain text.

type Block =
  | { kind: "paragraph"; text: string }
  | { kind: "heading"; text: string }
  | { kind: "list"; ordered: boolean; start: number; items: string[] }
  | { kind: "table"; head: string[]; rows: string[][] };

const BULLET = /^\s*[-*]\s+/;
const NUMBERED = /^\s*\d+[.)]\s+/;
const HEADING = /^#{1,6}\s+/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_RULE = /^\s*\|(\s*:?-+:?\s*\|)+\s*$/;

const cells = (line: string) =>
  line
    .trim()
    .slice(1, -1)
    .split("|")
    .map((cell) => cell.trim());

function parse(source: string): Block[] {
  const lines = source.replace(/\r/g, "").split("\n");
  const blocks: Block[] = [];
  const startsBlock = (line: string) =>
    BULLET.test(line) || NUMBERED.test(line) || HEADING.test(line) || TABLE_ROW.test(line);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
    } else if (HEADING.test(line)) {
      blocks.push({ kind: "heading", text: line.replace(HEADING, "") });
      i += 1;
    } else if (TABLE_ROW.test(line) && TABLE_RULE.test(lines[i + 1] ?? "")) {
      const head = cells(line);
      const rows: string[][] = [];
      for (i += 2; TABLE_ROW.test(lines[i] ?? ""); i += 1) rows.push(cells(lines[i]));
      blocks.push({ kind: "table", head, rows });
    } else if (BULLET.test(line) || NUMBERED.test(line)) {
      const ordered = NUMBERED.test(line);
      const marker = ordered ? NUMBERED : BULLET;
      // "2." on its own after a blank line must still read 2.
      const start = ordered ? Number.parseInt(line, 10) : 1;
      const items: string[] = [];
      for (; marker.test(lines[i] ?? ""); i += 1) items.push(lines[i].replace(marker, ""));
      blocks.push({ kind: "list", ordered, start, items });
    } else {
      const parts = [line];
      for (i += 1; lines[i]?.trim() && !startsBlock(lines[i]); i += 1) parts.push(lines[i]);
      blocks.push({ kind: "paragraph", text: parts.join(" ") });
    }
  }
  return blocks;
}

type Cite = (number: number) => ReactNode;

function inline(text: string, cite: Cite): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[\d+\])/).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={index}>{inline(part.slice(2, -2), cite)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code key={index} className="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em]">
          {part.slice(1, -1)}
        </code>
      );
    }
    const marker = /^\[(\d+)\]$/.exec(part);
    if (marker) return <span key={index}>{cite(Number(marker[1])) ?? part}</span>;
    return part;
  });
}

export function Markdown({ source, cite = () => null }: { source: string; cite?: Cite }) {
  return (
    <div className="flex min-w-0 flex-col gap-3 text-[0.9375rem] leading-7 [overflow-wrap:anywhere]">
      {parse(source).map((block, index) => {
        if (block.kind === "paragraph") return <p key={index}>{inline(block.text, cite)}</p>;
        if (block.kind === "heading") {
          return (
            <h3 key={index} className="text-base font-semibold">
              {inline(block.text, cite)}
            </h3>
          );
        }
        if (block.kind === "list") {
          const items = block.items.map((item, row) => <li key={row}>{inline(item, cite)}</li>);
          return block.ordered ? (
            <ol key={index} start={block.start} className="flex list-decimal flex-col gap-1 pl-5">
              {items}
            </ol>
          ) : (
            <ul key={index} className="flex list-disc flex-col gap-1 pl-5">
              {items}
            </ul>
          );
        }
        return (
          // A wide table scrolls inside its own box, never the page.
          <div
            key={index}
            role="region"
            aria-label="Table in the answer"
            tabIndex={0}
            className="max-w-full overflow-x-auto rounded-xl border border-neutral-200 focus-visible:outline-2 focus-visible:outline-ink"
          >
            <table className="w-max min-w-full border-collapse text-sm leading-6">
              <thead>
                <tr>
                  {block.head.map((cell, column) => (
                    <th
                      key={column}
                      scope="col"
                      className="border-b border-neutral-300 px-3 py-2 text-left font-semibold whitespace-nowrap"
                    >
                      {inline(cell, cite)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, r) => (
                  <tr key={r} className="border-b border-neutral-200 last:border-0">
                    {row.map((cell, column) => (
                      <td key={column} className="px-3 py-2 align-top whitespace-nowrap">
                        {inline(cell, cite)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}
