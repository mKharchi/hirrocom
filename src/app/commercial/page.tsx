import { redirect } from "next/navigation";
import { LogoutButton } from "@/app/components/logout-button";
import { getCurrentUser } from "@/lib/auth/service";

export default async function CommercialPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");
  if (user.role === "ADMIN") redirect("/admin/utilisateurs");

  return (
    <main className="dashboard">
      <header className="page-header"><div><p className="eyebrow">Hirrocom</p><h1>Bonjour, {user.name}</h1></div><LogoutButton /></header>
      <section className="notice"><h2>Gestion des commandes</h2><p>Cette fonctionnalité sera disponible dans la prochaine itération.</p></section>
    </main>
  );
}
