import type { ReactNode } from "react";
import { guardPage } from "@/server/middlewares/guardPage";

// Guard of the (consent) route group (/consent), #108. The privacy notice has its own group because a
// layout cannot see its own path, and /consent needs the opposite rule of /chat: it is shown only to
// someone signed in who has not accepted yet. The rules are in the auth module (pageRedirect).
export default async function ConsentAreaLayout({ children }: { children: ReactNode }) {
  await guardPage("consent");
  return children;
}
