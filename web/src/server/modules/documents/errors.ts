import "server-only";

/** A file names an older version (`supersedesId`) that does not exist. The controller answers 400. */
export class SupersededNotFoundError extends Error {
  constructor() {
    super("the document a file replaces does not exist");
    this.name = "SupersededNotFoundError";
  }
}
