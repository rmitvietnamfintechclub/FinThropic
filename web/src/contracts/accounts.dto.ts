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
