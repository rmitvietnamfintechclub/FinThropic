import { API_ROUTES } from "@/config/api-routes";
import {
  rosterPreviewDtoSchema,
  rosterResultDtoSchema,
  type RosterPreviewDto,
  type RosterResultDto,
} from "@/contracts/accounts.dto";
import { getJson } from "@/utils/http";

// Service: knows which routes to call and parses what comes back with the shared contracts.

const send = (csv: string): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ csv }),
});

/** What saving would do. Nothing is created. */
export function previewRoster(csv: string): Promise<RosterPreviewDto> {
  return getJson(`${API_ROUTES.users}/import/preview`, rosterPreviewDtoSchema, send(csv));
}

export function saveRoster(csv: string): Promise<RosterResultDto> {
  return getJson(`${API_ROUTES.users}/import`, rosterResultDtoSchema, send(csv));
}
