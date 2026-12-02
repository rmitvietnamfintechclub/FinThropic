import { AppearanceScope } from "@/common/ui/appearance/AppearanceScope";
import { ProfileMenu } from "@/components/accounts/ProfileMenu";
import { AdminShell } from "@/components/admin/AdminShell";

// Admin area: the sidebar stays while the screens change. Who may open these pages must be checked
// on the server here (#126, #138); until then only the local mock in proxy.ts does it.
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <>
      <AppearanceScope />
      <AdminShell account={<ProfileMenu />} compactAccount={<ProfileMenu compact />}>
        {children}
      </AdminShell>
    </>
  );
}
