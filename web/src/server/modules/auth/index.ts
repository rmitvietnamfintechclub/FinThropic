import "server-only";
import { profileReader } from "@/server/modules/accounts";
import { SupabaseSessionRepository } from "./repositories/session.repository";
import { DefaultAuthService } from "./services/auth.service";

// The only door into the auth module. Other modules import from here, never from inner folders.
export type * from "./interfaces/auth.interface";
export { AuthError } from "./errors";

export const authService = new DefaultAuthService(new SupabaseSessionRepository(), profileReader);
