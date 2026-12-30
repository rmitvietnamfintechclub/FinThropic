import "server-only";
import type { MockAccount } from "./config";

/** The name in the mock's own lists: the part of the email before the @. */
export const nameOf = (account: MockAccount) => account.email.split("@")[0].slice(0, 80);
