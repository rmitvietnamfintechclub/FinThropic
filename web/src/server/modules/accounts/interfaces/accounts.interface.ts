import "server-only";

/** A profile as stored: role and status are still plain text until the service checks them. */
export interface StoredProfile {
  userId: string;
  role: string;
  status: string;
}

export interface ProfileRepository {
  /** The caller's own profile row, read with their token; null when there is none. */
  findOwn(accessToken: string, userId: string): Promise<StoredProfile | null>;
}

export interface AccountsService {
  createAccount(input: {
    email: string;
    role: "member" | "ebmb" | "admin";
  }): Promise<{ id: string }>;
  deactivateAccount(id: string): Promise<void>;
  recordConsent(userId: string): Promise<void>;
}
