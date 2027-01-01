import "server-only";
import { createSpendController } from "./controllers/spend.controller";
import { SupabaseSpendRepository } from "./repositories/spend.repository";
import { DefaultSpendService } from "./services/spend.service";

// The only door into the admin module. Other modules import from here, never from inner folders.
export type * from "./interfaces/admin.interface";

// GET /api/admin/ai-spend (#559). The repository builds its admin client on each call, so importing
// this door never needs the environment.
export const spendController = createSpendController(
  new DefaultSpendService(new SupabaseSpendRepository()),
);
