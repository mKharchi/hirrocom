import { redirect } from "next/navigation";
import { AdminNav } from "@/app/admin/components/admin-nav";
import { getCurrentUser, listUsers } from "@/lib/auth/service";
import { canManageUsers, homePathFor } from "@/lib/auth/permissions";
import { UsersPanel } from "./users-panel";

export default async function UsersPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");
  if (!canManageUsers(user)) redirect(homePathFor(user.role));
  const users = await listUsers(25);

  return (
    <div className="app-shell">
      <AdminNav user={user} />
      <main className="dashboard">
      <header className="page-header"><h1>Utilisateurs</h1></header>
      <UsersPanel
        initialUsers={users.data}
        initialNextCursor={users.nextCursor}
        currentUserId={user.id}
      />
      </main>
    </div>
  );
}
