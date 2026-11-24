import { redirect } from "next/navigation";
import { AdminNav } from "@/app/admin/components/admin-nav";
import { getCurrentUser } from "@/lib/auth/service";
import { canManageProducts, homePathFor } from "@/lib/auth/permissions";
import { listProducts } from "@/lib/products/service";
import { ProductsPanel } from "./products-panel";

export default async function ProductsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");
  if (!canManageProducts(user)) redirect(homePathFor(user.role));

  const products = await listProducts({ limit: 50 });

  return (
    <div className="app-shell">
      <AdminNav user={user} />
      <main className="dashboard">
      <header className="page-header">
        <h1>Catalogue Produits</h1>
      </header>
      <ProductsPanel initialProducts={products.data} />
      </main>
    </div>
  );
}
