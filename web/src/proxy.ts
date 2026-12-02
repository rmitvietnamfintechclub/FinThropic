import { NextResponse, type NextRequest } from "next/server";
import { mockRedirect } from "@/server/mock/guard";

// TEMPORARY (see server/mock/config.ts). Runs before the pages below. With the mock off, which is
// the default and always the case in production, it changes nothing. The real guards belong to the
// route-group layouts (#126).
export function proxy(request: NextRequest) {
  const target = mockRedirect(request.nextUrl.pathname, request.headers.get("cookie"));
  return target ? NextResponse.redirect(new URL(target, request.url)) : NextResponse.next();
}

export const config = { matcher: ["/chat/:path*", "/admin/:path*", "/consent"] };
