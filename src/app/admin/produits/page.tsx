import { redirect } from "next/navigation";
import { AdminNav } from "@/app/admin/components/admin-nav";
import { LogoutButton } from "@/app/components/logout-button";
import { getCurrentUser } from "@/lib/auth/service";
import { listProducts } from "@/lib/products/service";
import { ProductsPanel } from "./products-panel";

export default async function ProductsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");
  if (user.role !== "ADMIN") redirect("/commercial");

  const products = await listProducts({ limit: 50 });

  return (
    <main className="dashboard">
      <header className="page-header">
        <div>
          <p className="eyebrow">Administration</p>
          <h1>Catalogue Produits</h1>
        </div>
        <LogoutButton />
      </header>
      <AdminNav />
      <ProductsPanel initialProducts={products.data} />
    </main>
  );
}
