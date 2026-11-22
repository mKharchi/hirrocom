import { redirect } from "next/navigation";
import { LogoutButton } from "@/app/components/logout-button";
import { getCurrentUser } from "@/lib/auth/service";
import { listOrders } from "@/lib/orders/service";
import type { SafeOrder } from "@/lib/orders/types";
import { CommercialNav } from "../components/commercial-nav";
import { toClientOrder } from "../order-ui";
import { OrdersPanel } from "./orders-panel";

export default async function CommercialOrdersPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/connexion");
  if (user.role !== "COMMERCIAL") redirect("/admin/utilisateurs");

  const [own, assigned, queue] = await Promise.all([
    listOrders({ commercialId: user.id, limit: 100 }),
    listOrders({ preparedById: user.id, limit: 100 }),
    listOrders({ status: "CONFIRMED", limit: 100 }),
  ]);
  const visibleOrders = [
    ...own.data,
    ...assigned.data.filter((order: SafeOrder) => order.commercialId !== user.id),
  ];

  return (
    <main className="dashboard">
      <header className="page-header">
        <div>
          <p className="eyebrow">Espace Commercial</p>
          <h1>Mes commandes</h1>
        </div>
        <LogoutButton />
      </header>

      <CommercialNav />

      <OrdersPanel
        currentUserId={user.id}
        initialOrders={visibleOrders.map(toClientOrder)}
        initialQueue={queue.data.map(toClientOrder)}
      />
    </main>
  );
}
