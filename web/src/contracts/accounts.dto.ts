import { z } from "zod";
import { roleDtoSchema } from "./roles";
import { pageOf, pageQueryShape } from "./paging";

// Wire contract for accepting the privacy notice (PBI-016.2 frontend, PBI-016.1 backend): POST
// /api/consent (#108, docs/ENDPOINTS.md). Rules for this folder: import only zod and other contracts
// (docs/adr/0011).

/** 200 from the consent route. The request has no body: the session says who is accepting. */
export const consentResponseDtoSchema = z.object({
  /** When the server saved the acceptance. ISO 8601, UTC. */
  consentAt: z.iso.datetime({ offset: true }),
  /** Decided by the server; the screen only uses it to choose where to go next. */
  role: roleDtoSchema,
});

export type ConsentResponseDto = z.infer<typeof consentResponseDtoSchema>;

// The signed-in person's own account (the settings dialog) ----------------------
//
// GET and PATCH /api/account (#364) and the password (#363) are built; the picture (#365) routes are
// still proposals. A person may change their display name, password and picture only. The email
// (their sign-in), role and status belong to an Admin.

export const ACCOUNT_NAME_MAX_LENGTH = 80;
/**
 * The one password rule (Project Leader, 8 Dec 2026). NIST SP 800-63B-4 asks for at least 15
 * characters when the password is the only sign-in factor, as it is here. Supabase Auth applies the
 * same number (`minimum_password_length` in supabase/config.toml); change both together.
 */
export const NEW_PASSWORD_MIN_LENGTH = 15;
/**
 * The longest new password, in UTF-8 bytes. Supabase Auth refuses more, because bcrypt reads only
 * the first 72 bytes. That is 72 characters without marks; a letter with a Vietnamese mark takes 2
 * or 3 bytes, so such a password reaches the limit sooner.
 */
export const NEW_PASSWORD_MAX_BYTES = 72;
/** A bound on any password field in a request, checked before the bytes are counted. */
const PASSWORD_MAX_LENGTH = 200;

/** Characters as Supabase Auth counts them: code points, so an emoji is one character, not two. */
export const countPasswordCharacters = (password: string) => [...password].length;

/** UTF-8 bytes, as Supabase Auth and bcrypt count them. */
export const countPasswordBytes = (password: string) => new TextEncoder().encode(password).length;

/**
 * A new password: on a password change, the reset page (#238) and the invitation's set-password
 * page (#105). Sent exactly as typed: no trimming, and no rules such as "one digit, one capital".
 * Both limits are counted the way Supabase Auth counts them, so a password this accepts is one Auth
 * accepts too.
 */
export const newPasswordSchema = z
  .string()
  .max(PASSWORD_MAX_LENGTH)
  .refine((password) => countPasswordCharacters(password) >= NEW_PASSWORD_MIN_LENGTH, {
    message: `use at least ${NEW_PASSWORD_MIN_LENGTH} characters`,
  })
  .refine((password) => countPasswordBytes(password) <= NEW_PASSWORD_MAX_BYTES, {
    message: `use at most ${NEW_PASSWORD_MAX_BYTES} bytes`,
  });

/** The picture a person may choose from. It is made small in the browser before it is sent. */
export const AVATAR_SOURCE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const AVATAR_SOURCE_MAX_BYTES = 5 * 1024 * 1024;
/** The side of the square that is sent, in pixels. */
export const AVATAR_SIZE = 256;
/** The longest data URL accepted, about 150 KB of image. */
export const AVATAR_MAX_CHARACTERS = 200_000;

/** A small raster picture as a data URL. Never SVG, which can carry script. */
const avatarDataUrlSchema = z
  .string()
  .max(AVATAR_MAX_CHARACTERS)
  .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/);

/** Where the picture is shown from: such a data URL, or a path on this site. Nothing else. */
const avatarUrlSchema = z.union([avatarDataUrlSchema, z.string().regex(/^\/(?!\/)[^\s\\]+$/)]);

/** POST /api/account/avatar. The reply is the account. DELETE removes the picture. */
export const avatarRequestDtoSchema = z.object({ image: avatarDataUrlSchema });

/** GET /api/account, and the reply of PATCH /api/account. */
export const accountDtoSchema = z.object({
  name: z.string().min(1).max(ACCOUNT_NAME_MAX_LENGTH),
  email: z.email(),
  role: roleDtoSchema,
  /** Null: no picture, so the initials are shown. */
  avatarUrl: avatarUrlSchema.nullable().default(null),
});

/** PATCH /api/account. Other fields, such as a role, are dropped. */
export const updateAccountRequestDtoSchema = z.object({
  name: z.string().trim().min(1).max(ACCOUNT_NAME_MAX_LENGTH),
});

/** POST /api/account/password. Passwords are sent exactly as typed. */
export const changePasswordRequestDtoSchema = z
  .object({
    currentPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
    newPassword: newPasswordSchema,
  })
  .refine((value) => value.newPassword !== value.currentPassword, {
    message: "the new password must differ from the current one",
    path: ["newPassword"],
  });

/** 204 with no body. */
export const changePasswordResponseDtoSchema = z.null();

export type AccountDto = z.infer<typeof accountDtoSchema>;
export type UpdateAccountRequestDto = z.infer<typeof updateAccountRequestDtoSchema>;
export type ChangePasswordRequestDto = z.infer<typeof changePasswordRequestDtoSchema>;

// Accounts an Admin manages ----------------------------------------------------
//
// POST /api/users is built (#105): the request and the account below are the one definition both the
// route and the admin screen use (ADR 0011). PATCH /api/users/:id is built for deactivating
// (#106) and for a role (#496): its contract below is the whole change the screen sends, and the route
// refuses reactivating with 400 until #237. The other routes of this section are still PROPOSED in docs/ENDPOINTS.md
// (#236, #237, #246).

/** A semester as the club writes it: the year, then A, B or C. For example "2026C". */
export const SEMESTER_PATTERN = /^\d{4}[ABC]$/;

/** Only RMIT addresses get an account: members sign in with <student id>@rmit.edu.vn. */
export const ACCOUNT_EMAIL_DOMAIN = "rmit.edu.vn";

export const userRoleDtoSchema = roleDtoSchema;
export const userStatusDtoSchema = z.enum(["active", "deactivated"]);

/** An account as an Admin sees it: 201 from POST /api/users, and one row of the list. Never password data. */
export const userDtoSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  email: z.email(),
  role: userRoleDtoSchema,
  status: userStatusDtoSchema,
  /** Null only for an account made without one, such as a seeded Admin. */
  semester: z.string().nullable(),
  /** Null: invited, never signed in. ISO 8601, UTC. */
  lastSignInAt: z.iso.datetime({ offset: true }).nullable(),
  /** ISO 8601, UTC. */
  createdAt: z.iso.datetime({ offset: true }),
});

export const userListDtoSchema = pageOf(userDtoSchema);

export const userQueryDtoSchema = z.object({
  ...pageQueryShape,
  search: z.string().max(200).default(""),
  role: userRoleDtoSchema.optional(),
  status: userStatusDtoSchema.optional(),
});

/** POST /api/users. Unknown fields are dropped, so a status or an id cannot be set. */
export const createUserRequestDtoSchema = z.object({
  /** Surrounding spaces are removed first, so "   " counts as empty and is rejected. */
  name: z.string().trim().min(1).max(ACCOUNT_NAME_MAX_LENGTH),
  /**
   * Stored lowercase, so "S1@RMIT.edu.vn" and "s1@rmit.edu.vn" are the same account. Only
   * @rmit.edu.vn, checked after lowercasing; a subdomain such as x.rmit.edu.vn is refused too. The
   * error is on the email field, so a form can show it there.
   */
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .pipe(
      z.email().endsWith(`@${ACCOUNT_EMAIL_DOMAIN}`, {
        message: `use an @${ACCOUNT_EMAIL_DOMAIN} address`,
      }),
    ),
  role: userRoleDtoSchema,
  /** Required. "2026c" is read as "2026C". */
  semester: z.string().trim().toUpperCase().regex(SEMESTER_PATTERN),
});

/** PATCH /api/users/:id changes one thing at a time. */
export const updateUserRequestDtoSchema = z
  .object({ role: userRoleDtoSchema.optional(), status: userStatusDtoSchema.optional() })
  .refine((change) => (change.role === undefined) !== (change.status === undefined), {
    message: "send a role or a status",
  });

export const invitationResponseDtoSchema = z.null();

// Roster import (PBI-031). The upload format is open; this PROPOSAL sends the CSV text.

export const ROSTER_MAX_CHARACTERS = 200_000;

export const rosterRequestDtoSchema = z.object({
  csv: z.string().min(1).max(ROSTER_MAX_CHARACTERS),
});

export const rosterRowDtoSchema = z.object({
  /** The line in the file, from 1 (the header). */
  line: z.int().positive(),
  name: z.string(),
  email: z.string(),
  role: z.string(),
  state: z.enum(["new", "existing", "invalid"]),
  reason: z.string().nullable(),
});

export const rosterPreviewDtoSchema = z.object({ rows: z.array(rosterRowDtoSchema) });

export const rosterResultDtoSchema = z.object({
  created: z.int().nonnegative(),
  existing: z.int().nonnegative(),
  invalid: z.array(rosterRowDtoSchema),
});

export type UserDto = z.infer<typeof userDtoSchema>;
export type UserRoleDto = z.infer<typeof userRoleDtoSchema>;
export type UserListDto = z.infer<typeof userListDtoSchema>;
export type UserQueryDto = z.infer<typeof userQueryDtoSchema>;
export type CreateUserRequestDto = z.infer<typeof createUserRequestDtoSchema>;
export type RosterRowDto = z.infer<typeof rosterRowDtoSchema>;
export type RosterPreviewDto = z.infer<typeof rosterPreviewDtoSchema>;
export type RosterResultDto = z.infer<typeof rosterResultDtoSchema>;
