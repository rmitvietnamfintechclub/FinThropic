import type { ReactNode } from "react";

export interface Column<T> {
  header: string;
  cell: (row: T) => ReactNode;
  /** The first column names the row: on a phone it heads the card, without a label. */
  primary?: boolean;
  /** For the header and the cells of the column, such as "md:text-right". */
  className?: string;
}

/**
 * A table from 768 px; below, each row is a card with the column name beside each value. The page
 * never scrolls sideways: a table too wide for its box scrolls inside it.
 */
export function DataTable<T>({
  label,
  columns,
  rows,
  rowKey,
}: {
  label: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
}) {
  return (
    <div className="max-w-full md:overflow-x-auto md:rounded-2xl md:border md:border-neutral-200">
      <table aria-label={label} className="w-full border-collapse text-sm max-md:block">
        <thead className="max-md:sr-only">
          <tr>
            {columns.map((column) => (
              <th
                key={column.header}
                scope="col"
                className={`border-b border-neutral-300 px-3 py-2.5 text-left font-semibold whitespace-nowrap ${column.className ?? ""}`}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="max-md:flex max-md:flex-col max-md:gap-3">
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              className="border-neutral-200 max-md:flex max-md:flex-col max-md:gap-2 max-md:rounded-2xl max-md:border max-md:p-4 md:border-b md:last:border-0"
            >
              {columns.map((column) => (
                <td
                  key={column.header}
                  className={`align-middle max-md:flex max-md:items-center max-md:justify-between max-md:gap-3 md:px-3 md:py-2.5 ${column.className ?? ""}`}
                >
                  {column.primary ? null : (
                    <span aria-hidden="true" className="flex-none text-ink-muted md:hidden">
                      {column.header}
                    </span>
                  )}
                  <div className="min-w-0 [overflow-wrap:anywhere] max-md:not-first:text-right">
                    {column.cell(row)}
                  </div>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
