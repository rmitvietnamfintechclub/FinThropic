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

/** An Admin tried to deactivate their own account. The controller answers 409 conflict. */
export class OwnAccountError extends Error {
  constructor() {
    super("an Admin cannot deactivate their own account");
    this.name = "OwnAccountError";
  }
}

/**
 * The acting Admin is no longer an active Admin, found inside the database transaction: another Admin
 * deactivated them a moment earlier. The controller answers 403 forbidden.
 */
export class NotAdminError extends Error {
  constructor() {
    super("the actor is no longer an active Admin");
    this.name = "NotAdminError";
  }
}
