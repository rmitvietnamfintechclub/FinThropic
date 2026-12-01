import { z } from "zod";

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

/** GET /api/account, and the reply of PATCH /api/account. */
export const accountDtoSchema = z.object({
  name: z.string().min(1).max(ACCOUNT_NAME_MAX_LENGTH),
  email: z.email(),
  role: z.enum(["member", "ebmb", "admin"]),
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
