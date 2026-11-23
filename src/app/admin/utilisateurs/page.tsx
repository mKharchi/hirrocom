import { redirect } from "next/navigation";
import { AdminNav } from "@/app/admin/components/admin-nav";
import { getCurrentUser, listUsers } from "@/lib/auth/service";
import { UsersPanel } from "./users-panel";

export default async function UsersPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");
  if (user.role !== "ADMIN") redirect("/commercial");
  const users = await listUsers(25);

  return (
    <div className="app-shell">
      <AdminNav />
      <main className="dashboard">
      <header className="page-header"><h1>Utilisateurs</h1></header>
      <UsersPanel initialUsers={users.data} />
      </main>
    </div>
  );
}
