import { redirect } from "next/navigation";
import { AdminNav } from "@/app/admin/components/admin-nav";
import { getCurrentUser, listOrderOwnerCandidates } from "@/lib/auth/service";
import {
  canManageOrders,
  canCreateOrder,
  canExportOrders,
  canBulkShipOrders,
  homePathFor,
} from "@/lib/auth/permissions";
import { listOrders } from "@/lib/orders/service";
import { AdminOrdersPanel } from "./orders-panel";

export default async function AdminOrdersPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");
  if (!canManageOrders(user)) redirect(homePathFor(user.role));

  const [todayOrders, earlierOrders, owners] = await Promise.all([
    listOrders({ bucket: "today", limit: 50, includeExchanges: true }),
    listOrders({ bucket: "earlier", limit: 50, includeExchanges: true }),
    listOrderOwnerCandidates(),
  ]);
  const commercials = owners.filter((item) => item.role === "COMMERCIAL");

  return (
    <div className="app-shell">
      <AdminNav user={user} />
      <main className="dashboard">
        <header className="page-header">
          <h1>Commandes</h1>
        </header>
        <AdminOrdersPanel
          userId={user.id}
          initialOrders={[...todayOrders.data, ...earlierOrders.data]}
          initialNextCursor={earlierOrders.nextCursor}
          commercials={commercials}
          owners={owners}
          userRole={user.role}
          canCreateOrder={canCreateOrder(user)}
          canExport={canExportOrders(user)}
          canBulkShip={canBulkShipOrders(user)}
        />
      </main>
    </div>
  );
}
