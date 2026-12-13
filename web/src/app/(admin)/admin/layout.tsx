import { AppearanceScope } from "@/common/ui/appearance/AppearanceScope";
import { ProfileMenu } from "@/components/accounts/ProfileMenu";
import { AdminShell } from "@/components/admin/AdminShell";

// Admin area: the sidebar stays while the screens change. Who may open these pages is checked on
// the server by the (admin) route-group layout one level up (#126, #138); this one only draws.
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
