import { redirect } from "next/navigation";
import { LogoutButton } from "@/app/components/logout-button";
import { getCurrentUser } from "@/lib/auth/service";
import { listProducts } from "@/lib/products/service";
import { CommercialCatalog } from "./commercial-catalog";
import { CommercialNav } from "./components/commercial-nav";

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

      <CommercialNav />

      <section className="notice">
        <h2>Comment passer une commande</h2>
        <p>
          Ajoutez les produits disponibles au panier, vérifiez les quantités, puis
          renseignez les informations du client pour enregistrer la commande.
          Retrouvez ensuite vos commandes et la file d&apos;attente de préparation
          dans « Mes commandes ».
        </p>
      </section>

      <div style={{ marginTop: "1.5rem" }}>
        <CommercialCatalog initialProducts={products.data} />
      </div>
    </main>
  );
}
