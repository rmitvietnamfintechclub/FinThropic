import "server-only";

/** The email already belongs to an account. The controller answers 409 conflict. */
export class EmailTakenError extends Error {
  constructor() {
    super("email already registered");
    this.name = "EmailTakenError";
  }
}

/** No account has this id. The controller answers 404 not_found. */
export class AccountNotFoundError extends Error {
  constructor() {
    super("account not found");
    this.name = "AccountNotFoundError";
  }
}

/** An Admin tried to deactivate their own account or change its role. The controller answers 409 conflict. */
export class OwnAccountError extends Error {
  constructor() {
    super("an Admin cannot change their own role or status");
    this.name = "OwnAccountError";
  }
}

/**
 * The acting Admin is no longer an active Admin, found inside the database transaction: another Admin
 * deactivated them, or changed their role, a moment earlier. The controller answers 403 forbidden.
 */
export class NotAdminError extends Error {
  constructor() {
    super("the actor is no longer an active Admin");
    this.name = "NotAdminError";
  }
}

/**
 * No invitation can be sent again: the person already accepted it (their email is confirmed in
 * Supabase Auth), or the account is deactivated (#236). The controller answers 409 conflict.
 */
export class NotInvitableError extends Error {
  constructor() {
    super("the account has accepted its invitation or is deactivated");
    this.name = "NotInvitableError";
  }
}

/** Supabase Auth refused to send another email for now (429). The controller answers 429 rate_limited. */
export class EmailRateLimitError extends Error {
  constructor() {
    super("Supabase Auth email rate limit");
    this.name = "EmailRateLimitError";
  }
}

/** A roster file lacks one of the columns name, email, role and semester (#497). The controller answers 400. */
export class RosterColumnsError extends Error {
  constructor() {
    super("the roster lacks a column");
    this.name = "RosterColumnsError";
  }
}
