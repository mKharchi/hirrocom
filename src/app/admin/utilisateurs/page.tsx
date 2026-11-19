import { redirect } from "next/navigation";
import { AdminNav } from "@/app/admin/components/admin-nav";
import { LogoutButton } from "@/app/components/logout-button";
import { getCurrentUser, listUsers } from "@/lib/auth/service";
import { UsersPanel } from "./users-panel";

export default async function UsersPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");
  if (user.role !== "ADMIN") redirect("/commercial");
  const users = await listUsers(25);

  return (
    <main className="dashboard">
      <header className="page-header"><div><p className="eyebrow">Administration</p><h1>Utilisateurs</h1></div><LogoutButton /></header>
      <AdminNav />
      <UsersPanel initialUsers={users.data} />
    </main>
  );
}
