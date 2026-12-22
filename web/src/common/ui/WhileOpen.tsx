import { memo, type ReactNode } from "react";

/**
 * What a dialog shows. While it closes it keeps the last thing it showed, because the caller often
 * clears its data at once and the dialog would empty before it is gone.
 */
export const WhileOpen = memo(
  function WhileOpen({ children }: { open: boolean; children: ReactNode }) {
    return children;
  },
  (_, next) => !next.open,
);
