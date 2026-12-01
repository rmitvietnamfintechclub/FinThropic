import { describe, expect, it } from "vitest";
import { withRateLimit } from "./withRateLimit";

const open = async () => new Response("secret data");
const request = new Request("http://localhost/x");
const context = { requestId: "r1" };

// A stub that lets requests through would make an unprotected route look protected.
// withAuth and withRole are real since #105 (see withAuth.test.ts); withRateLimit stays a stub until #107.
describe("security middleware stubs fail closed", () => {
  it("withRateLimit refuses", async () =>
    expect((await withRateLimit(10, open)(request, context)).status).toBe(501));
});
