"use client";

import { useState } from "react";
import { useDebounced } from "@/hooks/useDebounced";
import { useLoad } from "@/hooks/useLoad";
import { listEvents, type AuditFilters } from "./auditLog.service";

// State and event handlers of the audit log. No JSX.

const NO_FILTERS: AuditFilters = { actor: "", action: "", from: "", to: "", page: 1 };

export function useAuditLog() {
  const [filters, setFilters] = useState(NO_FILTERS);
  const actor = useDebounced(filters.actor);
  /** A start after the end would silently show nothing, so it is said instead. */
  const badRange = Boolean(filters.from && filters.to && filters.from > filters.to);
  const query = { ...filters, actor, to: badRange ? "" : filters.to };
  const list = useLoad(() => listEvents(query), JSON.stringify(query));

  return {
    list,
    filters,
    badRange,
    filtered: Boolean(filters.actor || filters.action || filters.from || filters.to),
    filter: (change: Partial<AuditFilters>) =>
      setFilters((all) => ({ ...all, page: 1, ...change })),
    clear: () => setFilters(NO_FILTERS),
  };
}
