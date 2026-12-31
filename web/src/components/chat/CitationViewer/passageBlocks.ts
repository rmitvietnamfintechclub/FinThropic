/** A run of text that is all inside the highlight, or all outside it. */
export interface Piece {
  text: string;
  cited: boolean;
  /** The first and the last cited piece of the whole text. */
  first?: boolean;
  last?: boolean;
}
export type PassageBlock =
  | { type: "text"; pieces: Piece[] }
  /** Rows of cells; each cell is a list of pieces. */
  | { type: "table"; rows: Piece[][][] };

/** Where the highlight is in the text: UTF-16 offsets, the end not included. */
export interface Highlight {
  start: number;
  end: number;
}

const CELL = " | ";
const NONE: Highlight = { start: 0, end: 0 };

/** Cuts the part of `source` from `from` to `to` where the highlight starts and ends. */
function cut(source: string, from: number, to: number, { start, end }: Highlight): Piece[] {
  const citedFrom = Math.min(Math.max(start, from), to);
  const citedTo = Math.max(Math.min(end, to), citedFrom);
  return [
    { text: source.slice(from, citedFrom), cited: false },
    { text: source.slice(citedFrom, citedTo), cited: true },
    { text: source.slice(citedTo, to), cited: false },
  ].filter((piece) => piece.text !== "");
}

/**
 * Splits the text of a source into text and tables (#456). The indexer writes a table row as one line
 * with " | " between the cells, so a run of such lines is one table. Every other line stays as it is.
 * The highlight (#409) may start and end anywhere, also in the middle of a cell.
 */
export function splitPassage(source: string, highlight: Highlight = NONE): PassageBlock[] {
  const blocks: PassageBlock[] = [];
  // Where the line being read starts, and where the text block it belongs to starts (-1: none).
  let at = 0;
  let textFrom = -1;
  /** Ends the text block before the line break in front of `at`. */
  const closeText = () => {
    if (textFrom < 0) return;
    blocks.push({ type: "text", pieces: cut(source, textFrom, at - 1, highlight) });
    textFrom = -1;
  };

  for (const line of source.split("\n")) {
    if (line.includes(CELL)) {
      closeText();
      let cellAt = at;
      const cells = line.split(CELL).map((cell) => {
        const from = cellAt + (cell.length - cell.trimStart().length);
        cellAt += cell.length + CELL.length;
        return cut(source, from, from + cell.trim().length, highlight);
      });
      const last = blocks.at(-1);
      if (last?.type === "table") last.rows.push(cells);
      else blocks.push({ type: "table", rows: [cells] });
    } else if (textFrom < 0) textFrom = at;
    at += line.length + 1;
  }
  closeText();

  const cited = blocks
    .flatMap((block) => (block.type === "text" ? block.pieces : block.rows.flat(2)))
    .filter((piece) => piece.cited);
  if (cited.length > 0) {
    cited[0].first = true;
    cited[cited.length - 1].last = true;
  }
  return blocks;
}
