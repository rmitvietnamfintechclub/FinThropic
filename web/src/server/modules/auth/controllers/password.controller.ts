import "server-only";
import { forgotPasswordRequestDtoSchema, setPasswordRequestDtoSchema } from "@/contracts/auth.dto";
import type { PasswordService } from "../interfaces/auth.interface";

// Controller: HTTP in, HTTP out for POST /api/auth/forgot-password and POST /api/auth/set-password
// (#238). Neither route uses or writes the session cookie.

/** The shape withErrorHandler calls. Declared here so the module does not import the middlewares. */
type Handler = (request: Request, context: { requestId: string }) => Promise<Response>;

export function createPasswordController(service: PasswordService) {
  const forgotPassword: Handler = async (request) => {
    // A body that is not JSON, or does not match the contract, throws a ZodError: 400 invalid_request.
    const { email } = forgotPasswordRequestDtoSchema.parse(
      await request.json().catch(() => undefined),
    );
    await service.requestReset(email);
    // One answer for an email with an account and one without.
    return new Response(null, { status: 202 });
  };

  const setPassword: Handler = async (request, { requestId }) => {
    const { tokenHash, type, password } = setPasswordRequestDtoSchema.parse(
      await request.json().catch(() => undefined),
    );
    const result = await service.setPassword({ tokenHash, type }, password);
    if (result === "invalid_link") {
      // The link is the credential here: expired, used or never sent, it signs nobody in.
      return Response.json({ error: "unauthenticated", requestId }, { status: 401 });
    }
    if (result === "password_refused") {
      // The contract counts as Auth does, so this is rare: Auth's own rules changed, for example a
      // hosted project with a stricter setting. The page asks for a new link and another password.
      return Response.json({ error: "password_refused", requestId }, { status: 400 });
    }
    return new Response(null, { status: 204 });
  };

  return { forgotPassword, setPassword };
}
