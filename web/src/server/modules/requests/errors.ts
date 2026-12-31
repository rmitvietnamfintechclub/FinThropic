import "server-only";

// What the service refuses; the controller turns each into its answer (docs/ENDPOINTS.md).

/** POST /api/requests: no answer with that requestId among the caller's own had no information. 404. */
export class AnswerNotFoundError extends Error {
  constructor() {
    super("no answer without information has that request id");
    this.name = "AnswerNotFoundError";
  }
}

/** No request has that id. 404. */
export class RequestNotFoundError extends Error {
  constructor() {
    super("no such request");
    this.name = "RequestNotFoundError";
  }
}

/** POST /api/requests/:id/take: another Admin took it first (AC3). 409, with their name. */
export class AlreadyTakenError extends Error {
  constructor(readonly handlerName: string) {
    super("the request was taken by another Admin");
    this.name = "AlreadyTakenError";
  }
}

/** POST /api/requests/:id/close by someone who has not taken it. 403. */
export class NotHandlerError extends Error {
  constructor() {
    super("only the Admin who took the request may close it");
    this.name = "NotHandlerError";
  }
}

/** POST /api/requests/:id/close on a request that is closed already. 409. */
export class AlreadyClosedError extends Error {
  constructor() {
    super("the request is closed already");
    this.name = "AlreadyClosedError";
  }
}

/** The document chosen on closing does not exist, or the requester may not read it. 400. */
export class InvalidDocumentError extends Error {
  constructor() {
    super("the document does not exist or the requester may not read it");
    this.name = "InvalidDocumentError";
  }
}
