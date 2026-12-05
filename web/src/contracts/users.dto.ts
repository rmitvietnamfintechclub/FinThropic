import { z } from "zod";
import { roleDtoSchema } from "./roles";

// Wire contract for the accounts an Admin manages: POST /api/users now (PBI-015.1, #105); the list and
// the changes reuse userDtoSchema later (#106, #246). One definition for both sides: the backend
// validator parses the request and the controller builds the response with it; the frontend service
// builds the request and parses the response with it. Rules for this folder: import only zod and
// other contracts (docs/adr/0011).

/** Longest name accepted, in characters. */
export const USER_NAME_MAX_LENGTH = 80;

/** A semester as the club writes it: the year, then A, B or C. For example "2026C". */
export const SEMESTER_PATTERN = /^\d{4}[ABC]$/;

export const userStatusDtoSchema = z.enum(["active", "deactivated"]);

// Request: POST /api/users -----------------------------------------------------

export const createUserRequestDtoSchema = z.object({
  /** Surrounding spaces are removed first, so "   " counts as empty and is rejected. */
  name: z.string().trim().min(1).max(USER_NAME_MAX_LENGTH),
  /** Stored lowercase, so "S1@RMIT.edu.vn" and "s1@rmit.edu.vn" are the same account. */
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  role: roleDtoSchema,
  /** Optional. Omitted, null or "" all mean not recorded; "2026c" is read as "2026C". */
  semester: z
    .union([z.string().trim().toUpperCase().regex(SEMESTER_PATTERN), z.literal(""), z.null()])
    .optional()
    .transform((value) => value || null),
});

export type CreateUserRequestDto = z.infer<typeof createUserRequestDtoSchema>;

// Response: 201 from POST /api/users, and one row of the list later ---------------

/** An account as an Admin sees it. Never password data. */
export const userDtoSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  email: z.email(),
  role: roleDtoSchema,
  status: userStatusDtoSchema,
  semester: z.string().nullable(),
  /** Null until the person first signs in, so always null right after the invitation. ISO 8601, UTC. */
  lastSignInAt: z.iso.datetime().nullable(),
  /** ISO 8601, UTC. */
  createdAt: z.iso.datetime(),
});

export type UserDto = z.infer<typeof userDtoSchema>;
