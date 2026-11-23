import { redirect } from "next/navigation";
import { AdminNav } from "@/app/admin/components/admin-nav";
import { getCurrentUser, listUsers } from "@/lib/auth/service";
import { listOrders } from "@/lib/orders/service";
import { AdminOrdersPanel } from "./orders-panel";

export default async function AdminOrdersPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");
  if (user.role !== "ADMIN") redirect("/commercial");

  const [orders, users] = await Promise.all([listOrders({ limit: 50 }), listUsers(100)]);
  const commercials = users.data.filter((item) => item.role === "COMMERCIAL");

  return (
    <div className="app-shell">
      <AdminNav />
      <main className="dashboard">
      <header className="page-header">
        <h1>Commandes</h1>
      </header>
      <AdminOrdersPanel
        initialOrders={orders.data}
        initialNextCursor={orders.nextCursor}
        commercials={commercials}
      />
      </main>
    </div>
  );
}
