import { describe, expect, it } from "vitest";
import type { PageArea, Role } from "../interfaces/auth.interface";
import { homeFor, pageRedirect } from "./pageAccess.service";

// The page rules of #126, cell by cell. `null` as the session stands for every way of not being
// signed in: no cookie, an invalid token, a deactivated account, no profile (getSession turns all of
// them into null).

const NO_SESSION = null;
const as = (role: Role) => ({ role });

describe("homeFor", () => {
  it.each([
    ["member", "/chat"],
    ["ebmb", "/chat"],
    ["admin", "/admin"],
  ] as const)("starts a %s on %s", (role, home) => {
    expect(homeFor(role)).toBe(home);
  });
});

describe("pageRedirect", () => {
  it.each([
    // [area, session, where to]: null means the page is shown.
    ["guest", NO_SESSION, null],
    ["guest", as("member"), "/chat"],
    ["guest", as("ebmb"), "/chat"],
    ["guest", as("admin"), "/admin"],
    ["member", NO_SESSION, "/sign-in"],
    ["member", as("member"), null],
    ["member", as("ebmb"), null],
    ["member", as("admin"), null],
    ["admin", NO_SESSION, "/sign-in"],
    ["admin", as("member"), "/chat"],
    ["admin", as("ebmb"), "/chat"],
    ["admin", as("admin"), null],
  ] as const)("in the %s area, %o goes to %s", (area, session, target) => {
    expect(pageRedirect(area, session)).toBe(target);
  });

  it("refuses an area it has no rule for, rather than showing the page", () => {
    expect(() => pageRedirect("staff" as PageArea, as("admin"))).toThrow(/no page rule/);
  });

  // A redirect must land on a page that is shown, or the browser bounces until it gives up.
  it("never sends anyone in a loop: one redirect at most, then the page is shown", () => {
    const areaOf: Record<string, PageArea> = {
      "/sign-in": "guest",
      "/chat": "member",
      "/admin": "admin",
    };
    for (const session of [NO_SESSION, as("member"), as("ebmb"), as("admin")]) {
      for (const start of ["guest", "member", "admin"] as const) {
        const first = pageRedirect(start, session);
        if (first === null) continue;
        const landing = areaOf[first];
        expect(landing, `${first} is the entry page of a route group`).toBeDefined();
        expect(pageRedirect(landing as PageArea, session)).toBeNull();
      }
    }
  });
});
