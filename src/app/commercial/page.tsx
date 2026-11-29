import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/service";
import { canCreateOrder, homePathFor } from "@/lib/auth/permissions";
import { listProducts } from "@/lib/products/service";
import { CommercialCatalog } from "./commercial-catalog";
import { CommercialNav } from "./components/commercial-nav";

export default async function CommercialPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");
  if (!canCreateOrder(user) || user.role !== "COMMERCIAL") redirect(homePathFor(user.role));

  const products = await listProducts({ limit: 100, availableOnly: true });

  return (
    <div className="app-shell commercial-app-shell">
      <CommercialNav user={user} />
      <main className="dashboard">
      <header className="page-header">
        <h1>Bonjour, {user.name}</h1>
      </header>

      <div style={{ marginTop: "1.5rem" }}>
        <CommercialCatalog initialProducts={products.data} />
      </div>
      </main>
    </div>
  );
}
