// Turns a rendered answer table into CSV (RFC 4180), for "Copy as CSV" (PBI-011.5, #94).
// It reads the cells as shown, so a citation marker is copied as its text, such as "[1]".

/** A plain number, which a spreadsheet reads as a number and not as a formula. */
const PLAIN_NUMBER = /^[+-]?\d[\d.,]*%?$/;

/**
 * A cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return can run as a formula when
 * the CSV is opened in a spreadsheet (OWASP "CSV Injection"), so such a cell gets a `'` in front.
 * A plain number such as -1,200 is left alone: it is data, and the prefix would turn it into text.
 */
function defused(value: string): string {
  return /^[=+\-@\t\r]/.test(value) && !PLAIN_NUMBER.test(value) ? `'${value}` : value;
}

/** One CSV field: quoted when it holds a comma, a quote or a line break; quotes are doubled. */
export function csvField(raw: string): string {
  const value = defused(raw);
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

/** Rows of fields as CSV text: fields joined by commas, rows ended by CRLF (RFC 4180). */
export function toCsv(rows: readonly (readonly string[])[]): string {
  return rows.map((row) => row.map(csvField).join(",")).join("\r\n");
}

/** The text of every cell of a table, header row first, as the reader sees it. */
export function tableRows(table: HTMLTableElement): string[][] {
  return [...table.rows].map((row) =>
    [...row.cells].map((cell) => (cell.textContent ?? "").replace(/\s+/g, " ").trim()),
  );
}
