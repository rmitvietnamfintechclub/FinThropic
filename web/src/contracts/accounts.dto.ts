import { z } from "zod";
import { pageOf, pageQueryShape } from "./paging";

// Wire contract for accepting the privacy notice (PBI-016.2 frontend, PBI-016.1 backend).
// PROPOSED: the route is not built yet (#108) and docs/ENDPOINTS.md leaves its path and response
// open; its owner and the Project Leader must agree these. Rules for this folder: import only zod
// and other contracts (docs/adr/0011).

/** 200 from the consent route. The request has no body: the session says who is accepting. */
export const consentResponseDtoSchema = z.object({
  /** When the server saved the acceptance. ISO 8601, UTC. */
  consentAt: z.iso.datetime(),
  /** Decided by the server; the screen only uses it to choose where to go next. */
  role: z.enum(["member", "ebmb", "admin"]),
});

export type ConsentResponseDto = z.infer<typeof consentResponseDtoSchema>;

// The signed-in person's own account (the settings dialog) ----------------------
//
// PROPOSED: no route or issue exists for these yet. A person may change their display name and
// password only. The email (their sign-in), role and status belong to an Admin.

export const ACCOUNT_NAME_MAX_LENGTH = 80;
export const NEW_PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 200;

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
  role: z.enum(["member", "ebmb", "admin"]),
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
    newPassword: z.string().min(NEW_PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH),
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
// PROPOSED: planned in docs/ENDPOINTS.md (#105, #106, #236, #237, #246), not built.

export const userRoleDtoSchema = z.enum(["member", "ebmb", "admin"]);
export const userStatusDtoSchema = z.enum(["active", "deactivated"]);

/** Never password data. */
export const userDtoSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  email: z.email(),
  role: userRoleDtoSchema,
  status: userStatusDtoSchema,
  /** Null: invited, never signed in. */
  lastSignInAt: z.iso.datetime().nullable(),
});

export const userListDtoSchema = pageOf(userDtoSchema);

export const userQueryDtoSchema = z.object({
  ...pageQueryShape,
  search: z.string().max(200).default(""),
  role: userRoleDtoSchema.optional(),
  status: userStatusDtoSchema.optional(),
});

export const createUserRequestDtoSchema = z.object({
  name: z.string().trim().min(1).max(ACCOUNT_NAME_MAX_LENGTH),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  role: userRoleDtoSchema,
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
export type CreateUserRequestDto = z.infer<typeof createUserRequestDtoSchema>;
export type RosterRowDto = z.infer<typeof rosterRowDtoSchema>;
export type RosterPreviewDto = z.infer<typeof rosterPreviewDtoSchema>;
export type RosterResultDto = z.infer<typeof rosterResultDtoSchema>;
