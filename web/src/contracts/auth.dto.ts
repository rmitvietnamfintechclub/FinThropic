import { z } from "zod";
import { newPasswordSchema } from "./accounts.dto";
import { roleDtoSchema } from "./roles";

// Wire contract for signing in and out (PBI-042.1 frontend, PBI-015.3 backend): POST
// /api/auth/sign-in and POST /api/auth/sign-out, built in #107, and for resetting a forgotten
// password (PBI-042.4, #238): POST /api/auth/forgot-password and POST /api/auth/set-password
// (docs/ENDPOINTS.md). One definition for both sides. Rules for this folder: import only zod and
// other contracts (docs/adr/0011).

/** Longest password sent to the server. Keeps a request bounded. */
export const SIGN_IN_PASSWORD_MAX_LENGTH = 200;

// Request --------------------------------------------------------------------

export const signInRequestDtoSchema = z.object({
  /** Surrounding spaces are removed first. */
  email: z.string().trim().pipe(z.email()),
  /** Sent exactly as typed: spaces can be part of a password. */
  password: z.string().min(1).max(SIGN_IN_PASSWORD_MAX_LENGTH),
});

export type SignInRequestDto = z.infer<typeof signInRequestDtoSchema>;

// Response -------------------------------------------------------------------

/** 200. The session itself is an HTTP-only cookie, never part of the body. */
export const signInResponseDtoSchema = z.object({
  /** Decided by the server; the screen only uses it to choose where to go next. */
  role: roleDtoSchema,
});

export type SignInResponseDto = z.infer<typeof signInResponseDtoSchema>;

// Sign-out -------------------------------------------------------------------

/** 204 from signing out: there is no body, which the HTTP helper reads as null. */
export const signOutResponseDtoSchema = z.null();

// Forgot password --------------------------------------------------------------

export const forgotPasswordRequestDtoSchema = z.object({
  /** The same rule as at sign-in. */
  email: signInRequestDtoSchema.shape.email,
});

export type ForgotPasswordRequestDto = z.infer<typeof forgotPasswordRequestDtoSchema>;

/**
 * 202 from asking for a reset link: there is no body. The same answer whether or not the email has
 * an account, so it never says which emails exist.
 */
export const forgotPasswordResponseDtoSchema = z.null();

// Set password -------------------------------------------------------------------

/** What a link from an email is for: a reset link (#238) or an invitation (#105). */
export const SET_PASSWORD_LINK_TYPES = ["recovery", "invite"] as const;

export const setPasswordRequestDtoSchema = z.object({
  /** `token_hash` from the link. Supabase Auth checks it; here it only has to look like one. */
  tokenHash: z
    .string()
    .max(256)
    .regex(/^[A-Za-z0-9_-]+$/),
  /** `type` from the link. */
  type: z.enum(SET_PASSWORD_LINK_TYPES),
  password: newPasswordSchema,
});

export type SetPasswordRequestDto = z.infer<typeof setPasswordRequestDtoSchema>;

/** 204 from setting the password: there is no body. The person then signs in with it. */
export const setPasswordResponseDtoSchema = z.null();
