import "server-only";
import { changePasswordRequestDtoSchema } from "@/contracts/accounts.dto";
import type { OwnPasswordService, Session } from "../interfaces/auth.interface";
import { cookieJar } from "./cookieJar";

/** The shape withAuth calls. Declared here so the module does not import the middlewares. */
type AuthedHandler = (
  request: Request,
  context: { requestId: string; session: Session },
) => Promise<Response>;

// Controller: HTTP in, HTTP out for POST /api/account/password (#363).
export function createOwnPasswordController(service: OwnPasswordService) {
  const change: AuthedHandler = async (request, { requestId, session }) => {
    // A body that is not JSON, or does not match the contract, throws a ZodError: 400 invalid_request.
    const input = changePasswordRequestDtoSchema.parse(await request.json().catch(() => undefined));
    const jar = cookieJar(request);
    const result = await service.change(jar.cookies, session.userId, input);
    if (result === "changed") return jar.apply(new Response(null, { status: 204 }));
    const error = result === "refused" ? "password_refused" : "invalid_request";
    return jar.apply(Response.json({ error, requestId }, { status: 400 }));
  };
  return { change };
}
