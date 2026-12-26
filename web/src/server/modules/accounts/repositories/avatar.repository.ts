import "server-only";
import { StorageApiError } from "@supabase/supabase-js";
import { createUserClient } from "@/server/config/supabase";
import { AVATARS_BUCKET } from "../constants/accounts.constants";
import type { Avatar, AvatarRepository } from "../interfaces/accounts.interface";
import type { UserClientFactory } from "./profile.repository";

// Repository: profile pictures in Storage (#365). One object per person, named their user id.
// Always with the person's own token, never the secret key (ADR 0005): the policy avatars_own_picture
// (20261224193307_avatars_bucket.sql) lets a person reach only their own object.
export class SupabaseAvatarRepository implements AvatarRepository {
  constructor(private readonly clientFor: UserClientFactory = createUserClient) {}

  // A list, not info(): it is a POST, which no cache answers, so a new picture shows at once.
  async savedAt(accessToken: string, userId: string): Promise<string | null> {
    const { data, error } = await this.bucket(accessToken).list("", { search: userId, limit: 1 });
    if (error) throw new Error(`avatar lookup failed: ${error.message}`);
    return data.find((object) => object.name === userId)?.updated_at ?? null;
  }

  async read(accessToken: string, userId: string): Promise<Uint8Array<ArrayBuffer> | null> {
    // Storage's cache can keep a replaced picture for a minute; a new nonce goes past it.
    const { data, error } = await this.bucket(accessToken).download(userId, {
      cacheNonce: crypto.randomUUID(),
    });
    if (error instanceof StorageApiError && error.code === "NoSuchKey") return null;
    if (error) throw new Error(`avatar read failed: ${error.message}`);
    return new Uint8Array(await data.arrayBuffer());
  }

  async save(accessToken: string, userId: string, avatar: Avatar): Promise<void> {
    const { error } = await this.bucket(accessToken).upload(userId, avatar.bytes, {
      contentType: avatar.type,
      upsert: true, // a new picture replaces the old one
    });
    if (error) throw new Error(`avatar save failed: ${error.message}`);
  }

  async remove(accessToken: string, userId: string): Promise<void> {
    // No picture is not an error: Storage answers with an empty list.
    const { error } = await this.bucket(accessToken).remove([userId]);
    if (error) throw new Error(`avatar removal failed: ${error.message}`);
  }

  private bucket(accessToken: string) {
    return this.clientFor(accessToken).storage.from(AVATARS_BUCKET);
  }
}
