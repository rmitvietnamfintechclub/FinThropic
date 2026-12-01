import { API_ROUTES } from "@/config/api-routes";
import { unansweredListDtoSchema, type UnansweredListDto } from "@/contracts/unanswered.dto";
import { getJson, queryString } from "@/utils/http";

// Service: knows which routes to call and parses what comes back with the shared contracts.

export function listUnanswered(page: number): Promise<UnansweredListDto> {
  return getJson(`${API_ROUTES.unanswered}${queryString({ page })}`, unansweredListDtoSchema, {
    cache: "no-store",
  });
}
