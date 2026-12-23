export type PassageBlock = { type: "text"; text: string } | { type: "table"; rows: string[][] };

const CELL = " | ";

/**
 * Splits a cited passage into text and tables (#456). The indexer writes a table row as one line with
 * " | " between the cells, so a run of such lines is one table. Every other line stays as it is.
 */
export function splitPassage(passage: string): PassageBlock[] {
  const blocks: PassageBlock[] = [];
  for (const line of passage.split("\n")) {
    const last = blocks.at(-1);
    if (line.includes(CELL)) {
      const cells = line.split(CELL).map((cell) => cell.trim());
      if (last?.type === "table") last.rows.push(cells);
      else blocks.push({ type: "table", rows: [cells] });
    } else if (last?.type === "text") last.text += `\n${line}`;
    else blocks.push({ type: "text", text: line });
  }
  return blocks;
}
