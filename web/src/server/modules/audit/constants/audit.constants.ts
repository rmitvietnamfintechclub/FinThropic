import "server-only";
import type { AUDIT_ACTIONS as AUDIT_ACTION_NAMES } from "@/contracts/audit.dto";

/**
 * Every sensitive action that is logged (AC3), as stored in audit_logs.action. The module that does
 * the action calls `auditService.record` with one of these keys, exactly once per action.
 */
export const AUDIT_ACTIONS = [
  "document.upload",
  "document.delete",
  "document.reclassify",
  "account.create",
  "account.change_role",
  "account.deactivate",
  "account.reactivate",
  "account.resend_invitation",
  "account.change_password",
  "request.send",
  "request.take",
  "request.done",
  "request.reject",
] as const;

/**
 * What GET /api/audit sends for each stored key: the action names in the shared contract, which the
 * audit screen shows and filters by. The type makes every key name a contract action.
 */
export const AUDIT_ACTION_NAMES_BY_KEY = {
  "document.upload": "upload",
  "document.delete": "delete document",
  "document.reclassify": "level change",
  "account.create": "create account",
  "account.change_role": "role change",
  "account.deactivate": "deactivate",
  "account.reactivate": "reactivated",
  "account.resend_invitation": "resend invitation",
  "account.change_password": "password changed",
  "request.send": "request sent",
  "request.take": "request taken",
  "request.done": "request answered",
  "request.reject": "request rejected",
} as const satisfies Record<(typeof AUDIT_ACTIONS)[number], (typeof AUDIT_ACTION_NAMES)[number]>;

/** Actions on an account store the account's user id as their target. */
export const ACCOUNT_ACTION_PREFIX = "account.";

/**
 * The club's time zone as an offset: Vietnam, UTC+7, with no daylight saving. The audit screen groups
 * events by the viewer's local day, so the date filter's days start at midnight here, not in UTC.
 */
export const CLUB_UTC_OFFSET = "+07:00";

/** The metadata key that lists every file of a batch upload. */
export const AUDIT_FILES_KEY = "files";
