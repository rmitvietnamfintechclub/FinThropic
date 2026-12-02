import { z } from "zod";

/** The three roles, the same values as the database check in docs/MODELS.md. Defined once. */
export const roleDtoSchema = z.enum(["member", "ebmb", "admin"]);
