import { redirect } from "next/navigation";

// /admin opens Documents (docs/design/DESIGN.md; the Project Leader decides).
export default function AdminPage() {
  redirect("/admin/documents");
}
