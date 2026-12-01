import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/service";
import { homePathFor } from "@/lib/auth/permissions";
import { listOrders } from "@/lib/orders/service";
import { CommercialNav } from "../components/commercial-nav";
import { toClientOrder } from "../order-ui";
import { OrdersPanel } from "./orders-panel";

export default async function CommercialOrdersPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");
  if (user.role !== "COMMERCIAL") redirect(homePathFor(user.role));

  const [today, earlier] = await Promise.all([
    listOrders({ commercialId: user.id, bucket: "today", limit: 50, includeExchanges: true }),
    listOrders({ commercialId: user.id, bucket: "earlier", limit: 50, includeExchanges: true }),
  ]);

  return (
    <div className="app-shell commercial-app-shell">
      <CommercialNav user={user} />
      <main className="dashboard">
      <header className="page-header">
        <h1>Mes commandes</h1>
      </header>

      <OrdersPanel
        currentUserId={user.id}
        initialTodayOrders={today.data.map(toClientOrder)}
        initialEarlierOrders={earlier.data.map(toClientOrder)}
        initialEarlierNextCursor={earlier.nextCursor}
      />
      </main>
    </div>
  );
}
