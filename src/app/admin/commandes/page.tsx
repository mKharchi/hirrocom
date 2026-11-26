import { redirect } from "next/navigation";
import { AdminNav } from "@/app/admin/components/admin-nav";
import { getCurrentUser, listUsers } from "@/lib/auth/service";
import { canManageOrders, canManageUsers, canCreateOrder, canExportOrders, canBulkShipOrders, homePathFor } from "@/lib/auth/permissions";
import { listOrders } from "@/lib/orders/service";
import { AdminOrdersPanel } from "./orders-panel";

export default async function AdminOrdersPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");
  if (!canManageOrders(user)) redirect(homePathFor(user.role));

  const orders = await listOrders({ limit: 50 });
  const users = canManageUsers(user) ? await listUsers(100) : null;
  const commercials = users?.data.filter((item) => item.role === "COMMERCIAL") ?? [];

  return (
    <div className="app-shell">
      <AdminNav user={user} />
      <main className="dashboard">
        <header className="page-header">
          <h1>Commandes</h1>
        </header>
        <AdminOrdersPanel
          userId={user.id}
          initialOrders={orders.data}
          initialNextCursor={orders.nextCursor}
          commercials={commercials}
          userRole={user.role}
          canCreateOrder={canCreateOrder(user)}
          canExport={canExportOrders(user)}
          canBulkShip={canBulkShipOrders(user)}
        />
      </main>
    </div>
  );
}
