import { redirect } from "next/navigation";
import { LogoutButton } from "@/app/components/logout-button";
import { getCurrentUser } from "@/lib/auth/service";
import { listProducts } from "@/lib/products/service";
import { CommercialCatalog } from "./commercial-catalog";

export default async function CommercialPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");
  if (user.role === "ADMIN") redirect("/admin/utilisateurs");

  const products = await listProducts({ limit: 100 });

  return (
    <main className="dashboard">
      <header className="page-header">
        <div>
          <p className="eyebrow">Espace Commercial</p>
          <h1>Bonjour, {user.name}</h1>
        </div>
        <LogoutButton />
      </header>

      <section className="notice">
        <h2>Gestion des commandes</h2>
        <p>La création et le suivi des commandes seront disponibles dans la prochaine itération.</p>
      </section>

      <CommercialCatalog initialProducts={products.data} />
    </main>
  );
}
