import { redirect } from "next/navigation";
import { AdminNav } from "@/app/admin/components/admin-nav";
import { LogoutButton } from "@/app/components/logout-button";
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
    <main className="dashboard">
      <header className="page-header">
        <div>
          <p className="eyebrow">Administration</p>
          <h1>Commandes</h1>
        </div>
        <LogoutButton />
      </header>
      <AdminNav />
      <AdminOrdersPanel
        initialOrders={orders.data}
        initialNextCursor={orders.nextCursor}
        commercials={commercials}
      />
    </main>
  );
}
