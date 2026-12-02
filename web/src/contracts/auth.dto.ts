import { z } from "zod";
import { roleDtoSchema } from "./roles";

// Wire contract for signing in (PBI-042.1 frontend, PBI-015.3 backend). PROPOSED: the route is not
// built yet (#107); its owner and the Project Leader must agree these shapes before it is. One
// definition for both sides. Rules for this folder: import only zod and other contracts
// (docs/adr/0011).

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

/** 204 from signing out: there is no body, which the HTTP helper reads as null. PROPOSED (#107). */
export const signOutResponseDtoSchema = z.null();
