import type { ReactNode } from "react";
import { guardPage } from "@/server/middlewares/guardPage";

// Guard of the (guest) route group (/sign-in), #126. It renders nothing of its own: it checks the
// session on the server and redirects, or returns the pages unchanged. The rules are in the auth
// module (pageRedirect).
export default async function GuestAreaLayout({ children }: { children: ReactNode }) {
  await guardPage("guest");
  return children;
}
