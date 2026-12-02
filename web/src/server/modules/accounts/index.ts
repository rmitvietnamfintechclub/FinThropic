import "server-only";
import { SupabaseProfileRepository } from "./repositories/profile.repository";

// The only door into the accounts module. Other modules import from here, never from inner folders.
export type * from "./interfaces/accounts.interface";

// The caller's own profile, read with their token (Row Level Security applies). The auth module uses it.
export const profileReader = new SupabaseProfileRepository();
