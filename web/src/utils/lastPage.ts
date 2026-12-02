/**
 * When a page past the first comes back empty (its last row was deleted, say), the page to show
 * instead: the last one that has rows. Otherwise null.
 */
export function pageToGoBackTo(list: {
  items: unknown[];
  page: number;
  pageSize: number;
  total: number;
}): number | null {
  if (list.items.length > 0 || list.page <= 1) return null;
  return Math.max(1, Math.min(list.page - 1, Math.ceil(list.total / list.pageSize)));
}
