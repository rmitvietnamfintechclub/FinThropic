import "server-only";

export const AUDIT_ACTIONS = [
  "account.create",
  "account.deactivate",
  "document.delete",
  "document.reclassify",
] as const;
