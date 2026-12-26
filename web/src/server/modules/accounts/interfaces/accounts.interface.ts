import "server-only";
import type {
  CreateUserRequestDto,
  RosterResultDto,
  RosterRowDto,
  UserQueryDto,
  UserRoleDto,
} from "@/contracts/accounts.dto";

/** A profile as stored: role and status are still plain text until the service checks them. */
export interface StoredProfile {
  userId: string;
  role: string;
  status: string;
  /** When the person accepted the privacy notice, as stored; null until they do (#108). */
  consentAt: string | null;
}

export interface ProfileRepository {
  /** The caller's own profile row, read with their token; null when there is none. */
  findOwn(accessToken: string, userId: string): Promise<StoredProfile | null>;
}

/** What an Admin gives to create an account, already checked by the validator. */
export type NewAccount = CreateUserRequestDto;

/** A profile row as stored. */
export interface StoredAccount {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  semester: string | null;
  createdAt: string;
}

/** An account as an Admin sees it: the profile plus when the person last signed in. */
export interface Account extends StoredAccount {
  lastSignInAt: string | null;
}

/**
 * The account list as an Admin filters it (#246), in stored values: the service has already trimmed
 * the search and turned the page number into an offset.
 */
export interface AccountListFilter {
  /** Part of the name or email, any case, matched as plain text. Empty: everyone. */
  search: string;
  /** Null: every role. */
  role: string | null;
  /** Null: every status. */
  status: string | null;
  /** The accounts to skip, then the most to return: one page. */
  offset: number;
  limit: number;
}

/** One page of the account list, newest first, with how many accounts match in all. */
export interface AccountPage {
  accounts: Account[];
  page: number;
  pageSize: number;
  total: number;
}

export interface AccountListReader {
  /**
   * One page of accounts that match, newest first (`createdAt`, then `id`), each with when the person
   * last signed in, and the number that match in all. Past the last page: no accounts, the real total.
   */
  list(filter: AccountListFilter): Promise<{ accounts: Account[]; total: number }>;
}
/** What public.deactivate_account answers (migration 20261208095705_deactivate_account.sql). */
export type DeactivateOutcome =
  "deactivated" | "already_deactivated" | "own_account" | "not_admin" | "not_found";

/** What public.change_account_role answers (migration 20261222070323_change_account_role.sql). */
export type ChangeRoleOutcome = "changed" | "own_account" | "not_admin" | "not_found";

export interface ProfileWriter {
  /** Inserts the profile of a new auth user. Throws EmailTakenError when a profile has this email. */
  insert(userId: string, account: NewAccount): Promise<StoredAccount>;
  /** Sets the status to deactivated and deletes the person's sessions, in one transaction. */
  deactivate(userId: string, actorId: string): Promise<DeactivateOutcome>;
  /** Sets a deactivated profile back to active. Any other profile is left as it is. */
  reactivate(userId: string): Promise<void>;
  /** Changes the role, after checking under a lock that the actor is still an active Admin. */
  changeRole(userId: string, role: UserRoleDto, actorId: string): Promise<ChangeRoleOutcome>;
}

export interface AccountReader {
  /** Anyone's profile, read as the server (an Admin's request only); null when there is none. */
  findById(userId: string): Promise<StoredAccount | null>;
}

export interface AuthUserRepository {
  /** Creates an auth user with no password and returns its id. Throws EmailTakenError if the email exists. */
  create(email: string): Promise<string>;
  /**
   * Emails the invitation link with which the person sets a password and signs in. Sending it again
   * makes the earlier link stop working. Throws NotInvitableError when the person has already
   * accepted, and EmailRateLimitError when Supabase Auth sends no more emails for now.
   */
  sendInvitation(email: string): Promise<void>;
  /**
   * Whether the person accepted their invitation: their email is confirmed in Supabase Auth.
   * Throws AccountNotFoundError when there is no such auth user.
   */
  invitationAccepted(userId: string): Promise<boolean>;
  /** Deletes the auth user; its profile goes with it (on delete cascade). */
  remove(userId: string): Promise<void>;
  /** When the person last signed in, or null if never (or no such auth user). */
  lastSignInAt(userId: string): Promise<string | null>;
}

export interface AccountsService {
  /** Creates the account as the given Admin, invites the person and writes the audit event. */
  createAccount(actorId: string, input: NewAccount): Promise<Account>;
  /** One page of the account list for the Admin screen (#246). */
  listAccounts(query: UserQueryDto): Promise<AccountPage>;
  /** Deactivates the account as the given Admin and ends the person's sessions (#106). */
  deactivateAccount(actorId: string, userId: string): Promise<Account>;
  /** Lets a deactivated person sign in again with their old password, as the given Admin (#237). */
  reactivateAccount(actorId: string, userId: string): Promise<Account>;
  /** Changes the account's role as the given Admin; it counts from the person's next request (#496). */
  changeRole(actorId: string, userId: string, role: UserRoleDto): Promise<Account>;
  /**
   * Emails the invitation again, as the given Admin, to an account that never accepted it (#236), and
   * writes the audit event.
   */
  resendInvitation(actorId: string, userId: string): Promise<void>;
  /**
   * Saves that the person accepted the privacy notice, and returns when they did (#108). The first
   * time is kept: accepting again returns the time already saved.
   */
  recordConsent(userId: string): Promise<string>;
}

/** What a person's own account shows from their profile (#364). The role comes from the session. */
export interface StoredOwnAccount {
  name: string;
  email: string;
}

export interface OwnAccountRepository {
  /** The caller's own name and email, read with their token; null when they have no profile. */
  read(accessToken: string, userId: string): Promise<StoredOwnAccount | null>;
  /** Saves the person's display name and nothing else. False when there is no such profile. */
  rename(userId: string, name: string): Promise<boolean>;
}

export type AvatarType = "image/jpeg" | "image/png" | "image/webp";

/** A profile picture whose bytes have been checked to be of this type (#365). */
export interface Avatar {
  type: AvatarType;
  bytes: Uint8Array<ArrayBuffer>;
}

/** The person's own picture, always with their token. */
export interface AvatarRepository {
  /** When the picture was last saved, ISO 8601; null when there is none. */
  savedAt(accessToken: string, userId: string): Promise<string | null>;
  /** The picture's bytes, not checked; null when there is none. */
  read(accessToken: string, userId: string): Promise<Uint8Array<ArrayBuffer> | null>;
  /** Saves the picture in place of the one before. */
  save(accessToken: string, userId: string, avatar: Avatar): Promise<void>;
  /** Removes the picture; does nothing when there is none. */
  remove(accessToken: string, userId: string): Promise<void>;
}

/** The own account as the settings dialog shows it. `avatarUrl` is a path on this site, or null. */
export interface OwnAccount extends StoredOwnAccount {
  avatarUrl: string | null;
}

export interface OwnAccountService {
  /** The signed-in person's own account (#364). */
  read(accessToken: string, userId: string): Promise<OwnAccount>;
  /** Changes the signed-in person's display name, already checked, and returns the account as saved. */
  rename(accessToken: string, userId: string, name: string): Promise<OwnAccount>;
  /** Saves the signed-in person's picture, already checked, and returns the account (#365). */
  saveAvatar(accessToken: string, userId: string, avatar: Avatar): Promise<OwnAccount>;
  /** Removes the signed-in person's picture, if any, and returns the account. */
  removeAvatar(accessToken: string, userId: string): Promise<OwnAccount>;
  /** The bytes of the signed-in person's picture, not checked; null when there is none. */
  readAvatar(accessToken: string, userId: string): Promise<Uint8Array<ArrayBuffer> | null>;
}

export interface ConsentRepository {
  /**
   * Saves `at` as the person's consent time if none is saved yet, and returns the time that is
   * kept: `at`, or the earlier one. Null when there is no such profile.
   */
  recordFirst(userId: string, at: string): Promise<string | null>;
}

export interface ExistingEmailReader {
  /** Which of these emails (lowercase) already have an account. An Admin's request only. */
  findExisting(emails: string[]): Promise<Set<string>>;
}

/** What an import did. `invalid` holds every line that made no account, each with its reason. */
export type RosterResult = RosterResultDto;

export interface RosterService {
  /** What saving this CSV would do, line by line. Nothing is created. Throws RosterColumnsError. */
  preview(csv: string): Promise<RosterRowDto[]>;
  /** Creates the new lines as the given Admin and invites each person. Throws RosterColumnsError. */
  save(actorId: string, csv: string): Promise<RosterResult>;
}
