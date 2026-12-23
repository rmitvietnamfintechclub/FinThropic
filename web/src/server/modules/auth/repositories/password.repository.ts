import "server-only";
import { isAuthRetryableFetchError, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/server/config/database.types";
import { createUserClient } from "@/server/config/supabase";
import type {
  LinkSession,
  PasswordLink,
  PasswordRepository,
  ResetLinkResult,
} from "../interfaces/auth.interface";
import { authErrorText, isAuthRefusal, isPasswordRefusal } from "./authErrors";

// Repository: Supabase Auth for a forgotten password (#238). The email's link carries a token hash
// (supabase/templates/recovery.html), and the server checks it only when the person sends the new
// password. Opening the link checks nothing, so an email scanner that follows links cannot use it up.
export class SupabasePasswordRepository implements PasswordRepository {
  // A new client for each call: the link's session lives in that client's memory only.
  constructor(private readonly client: () => SupabaseClient<Database> = () => createUserClient()) {}

  async sendResetLink(email: string): Promise<ResetLinkResult> {
    const { error } = await this.client().auth.resetPasswordForEmail(email);
    if (!error) return { kind: "accepted" };
    // Status 0: Auth could not be reached, the same for every address, so it may fail the request.
    // Any answer from Auth is not: a throttled email or a mail server error (a 500) happens only
    // for an address with an account, and failing the request would say that it has one.
    if (isAuthRetryableFetchError(error) && error.status === 0) {
      throw new Error(`reset email failed: ${error.message}`);
    }
    return { kind: "not_sent", reason: authErrorText(error) };
  }

  async openLink(link: PasswordLink): Promise<LinkSession | null> {
    const client = this.client();
    const { data, error } = await client.auth.verifyOtp({
      type: link.type,
      token_hash: link.tokenHash,
    });
    if (error) {
      // Supabase says "otp_expired" for an expired, used or unknown link alike.
      if (isAuthRefusal(error)) return null;
      throw new Error(`link check failed: ${authErrorText(error)}`);
    }
    if (!data.session) throw new Error("link check failed: Auth answered without a session");

    return {
      setPassword: async (password) => {
        const { error: updateError } = await client.auth.updateUser({ password });
        // "same_password": the account already has this password, which is the result asked for.
        if (!updateError || updateError.code === "same_password") return "set";
        // A refusal is an answer about the password, not a failure: the person can choose another.
        if (isPasswordRefusal(updateError)) return "refused";
        throw new Error(`password update failed: ${authErrorText(updateError)}`);
      },
      endAllSessions: async () => {
        // "global" ends every session of the account at Auth, the link's own one too.
        const { error: signOutError } = await client.auth.signOut({ scope: "global" });
        if (signOutError) throw new Error(`sign-out failed: ${signOutError.message}`);
      },
    };
  }
}
