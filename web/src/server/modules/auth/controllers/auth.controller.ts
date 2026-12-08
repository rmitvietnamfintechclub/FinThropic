import "server-only";
import { signInRequestDtoSchema, signInResponseDtoSchema } from "@/contracts/auth.dto";
import type { SignInService } from "../interfaces/auth.interface";
import { cookieJar } from "./cookieJar";

// Controller: HTTP in, HTTP out for POST /api/auth/sign-in and POST /api/auth/sign-out (#107).
// The session goes in an HTTP-only cookie and never in a response body.

/** The shape withErrorHandler calls. Declared here so the module does not import the middlewares. */
type Handler = (request: Request, context: { requestId: string }) => Promise<Response>;

export function createAuthController(service: SignInService) {
  const signIn: Handler = async (request, { requestId }) => {
    // A body that is not JSON, or does not match the contract, throws a ZodError: 400 invalid_request.
    const credentials = signInRequestDtoSchema.parse(await request.json().catch(() => undefined));
    const jar = cookieJar(request);
    const result = await service.signIn(jar.cookies, credentials);

    switch (result.kind) {
      case "signed_in":
        return jar.apply(Response.json(signInResponseDtoSchema.parse({ role: result.role })));
      case "deactivated":
        return jar.apply(Response.json({ error: "forbidden", requestId }, { status: 403 }));
      case "refused":
        // One answer for a wrong password, an unknown email and an account that cannot be used.
        return jar.apply(Response.json({ error: "unauthenticated", requestId }, { status: 401 }));
    }
  };

  const signOut: Handler = async (request) => {
    // Always 204: signed in, signed out already, or with an expired session, the result is the same.
    const jar = cookieJar(request);
    await service.signOut(jar.cookies);
    return jar.apply(new Response(null, { status: 204 }));
  };

  return { signIn, signOut };
}
