import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import { spendController } from "@/server/modules/admin";

// Route: a thin file. GET /api/admin/ai-spend: the AI spend this month and since launch, against the
// USD 30 budget, with a warning from 70% on (#559, PBI-053 AC3 to AC5; docs/ENDPOINTS.md).
export const GET = withErrorHandler(withAuth(withRole(["admin"], spendController.show)));
