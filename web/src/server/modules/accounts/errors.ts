import "server-only";

/** The email already belongs to an account. The controller answers 409 conflict. */
export class EmailTakenError extends Error {
  constructor() {
    super("email already registered");
    this.name = "EmailTakenError";
  }
}
