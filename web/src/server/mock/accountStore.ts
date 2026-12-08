import "server-only";
import type { MockAccount } from "./config";

// TEMPORARY MOCK STORAGE for changes made in the settings dialog. In memory only, never written
// to a file: a restart or /api/mock/reset brings back the names and passwords of .env.local.
// Kept on globalThis because each route may be bundled on its own.

interface Changes {
  names: Map<string, string>;
  passwords: Map<string, string>;
  avatars: Map<string, string>;
}

const holder = globalThis as typeof globalThis & { mockAccountChanges?: Changes };

function changes(): Changes {
  holder.mockAccountChanges ??= { names: new Map(), passwords: new Map(), avatars: new Map() };
  return holder.mockAccountChanges;
}

export const resetMockAccounts = () => {
  holder.mockAccountChanges = undefined;
};

/** Until it is changed, the name is the part of the email before the @. */
export const nameOf = (account: MockAccount) =>
  changes().names.get(account.email) ?? account.email.split("@")[0].slice(0, 80);

export const passwordOf = (account: MockAccount) =>
  changes().passwords.get(account.email) ?? account.password;

export const avatarOf = (account: MockAccount) => changes().avatars.get(account.email) ?? null;

/** Null removes the picture. */
export function saveAvatar(email: string, image: string | null): void {
  if (image) changes().avatars.set(email, image);
  else changes().avatars.delete(email);
}

export const saveName = (email: string, name: string) => void changes().names.set(email, name);

export const savePassword = (email: string, password: string) =>
  void changes().passwords.set(email, password);
