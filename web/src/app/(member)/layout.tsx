import type { ReactNode } from "react";
import { guardPage } from "@/server/middlewares/guardPage";

// Guard of the (member) route group (/chat), #126; /consent has its own group (#108). It renders
// nothing of its own: it checks the session on the server and redirects, or returns the pages
// unchanged. The rules are in the auth module (pageRedirect).
export default async function MemberAreaLayout({ children }: { children: ReactNode }) {
  await guardPage("member");
  return children;
}
