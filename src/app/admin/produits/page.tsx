import { redirect } from "next/navigation";
import { AdminNav } from "@/app/admin/components/admin-nav";
import { getCurrentUser, listOrderOwnerCandidates } from "@/lib/auth/service";
import { canCreateOrder, canManageProducts, homePathFor } from "@/lib/auth/permissions";
import { listProducts } from "@/lib/products/service";
import { ProductsPanel } from "./products-panel";

export default async function ProductsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");
  if (!canManageProducts(user)) redirect(homePathFor(user.role));

  const mayCreateOrder = canCreateOrder(user);
  const [products, owners] = await Promise.all([
    listProducts({ limit: 50 }),
    mayCreateOrder ? listOrderOwnerCandidates() : Promise.resolve([]),
  ]);
  const commercials = owners.filter((owner) => owner.role === "COMMERCIAL");

  return (
    <div className="app-shell">
      <AdminNav user={user} />
      <main className="dashboard">
      <header className="page-header">
        <h1>Catalogue Produits</h1>
      </header>
      <ProductsPanel
        initialProducts={products.data}
        userId={user.id}
        userRole={user.role}
        commercials={commercials}
        canCreateOrder={mayCreateOrder}
      />
      </main>
    </div>
  );
}
