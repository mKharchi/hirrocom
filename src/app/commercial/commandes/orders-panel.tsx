"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { OrderDeepLinkSync } from "@/app/components/order-deep-link";
import { CANCELLABLE_STATUSES } from "@/lib/orders/status-meta";
import { fetchJson } from "@/lib/query/fetch";
import { buildOrderListQueryFn } from "@/lib/query/orders";
import { orderKeys } from "@/lib/query/keys";
import {
  ORDER_STATUS_BADGES,
  ORDER_STATUS_LABELS,
  ORDER_STATUS_OPTIONS,
  formatDate,
  formatDateTime,
  formatPrice,
  formatReductionLabel,
  lineTotal,
  orderFinancials,
  toClientOrder,
  type ClientOrder,
} from "../order-ui";

const PAGE_SIZE = 50;

function readErrorMessage(payload: unknown, fallback: string) {
  if (!payload || typeof payload !== "object") return fallback;
  const error = (payload as { error?: { message?: unknown } }).error;
  return typeof error?.message === "string" && error.message.trim() ? error.message : fallback;
}

function isCancellable(order: ClientOrder) {
  return CANCELLABLE_STATUSES.includes(order.status);
}

function isPostShipmentCancellable(order: ClientOrder) {
  return order.status === "SHIPPED";
}

function hasExchange(order: ClientOrder) {
  return (order.exchanges?.length ?? 0) > 0;
}

function ExchangeHistory({ order }: { order: ClientOrder }) {
  if (!order.exchanges?.length) return null;
  return (
    <section style={{ marginTop: "1.25rem" }}>
      <h3 style={{ marginBottom: ".75rem" }}>Historique des échanges</h3>
      {order.exchanges.map((exchange) => (
        <article key={exchange.id} className="card" style={{ padding: "1rem", marginBottom: ".75rem" }}>
          <strong>{formatDateTime(exchange.createdAt)}</strong>
          <span className="muted"> — {ORDER_STATUS_LABELS[exchange.previousStatus]} → {ORDER_STATUS_LABELS[exchange.nextStatus]}</span>
          <dl className="detail-list" style={{ marginTop: ".7rem" }}>
            <div><dt>Ancien total</dt><dd>{formatPrice(exchange.previousTotalAmount)}</dd></div>
            <div><dt>Nouveau total</dt><dd>{formatPrice(exchange.newTotalAmount)}</dd></div>
            <div>
              <dt>Retours</dt>
              <dd>{exchange.returnedItems.length ? exchange.returnedItems.map((item) => `${item.productName} ×${item.returnedQuantity} (${item.sellableQuantity} vendable${item.sellableQuantity > 1 ? "s" : ""})`).join(", ") : "Aucun"}</dd>
            </div>
            <div><dt>Remplacements</dt><dd>{exchange.replacementItems.length ? exchange.replacementItems.map((item) => `${item.productName} ×${item.quantity}`).join(", ") : "Aucun"}</dd></div>
          </dl>
        </article>
      ))}
    </section>
  );
}

function CarrierReturnHistory({ order }: { order: ClientOrder }) {
  if (!order.carrierReturns?.length) return null;
  return (
    <section style={{ marginTop: "1.25rem" }}>
      <h3 style={{ marginBottom: ".75rem" }}>Retours transporteur</h3>
      {order.carrierReturns.map((carrierReturn) => (
        <article key={carrierReturn.id} className="card" style={{ padding: "1rem", marginBottom: ".75rem" }}>
          <strong>{formatDateTime(carrierReturn.createdAt)}</strong>
          <span className="muted"> — {carrierReturn.actor?.name || carrierReturn.actor?.username || "Utilisateur archivé"}</span>
          <dl className="detail-list" style={{ marginTop: ".7rem" }}>
            <div>
              <dt>Inspection</dt>
              <dd>{carrierReturn.returnedItems.map((item) => `${item.productName} ×${item.returnedQuantity} (${item.sellableQuantity} remis en stock${item.returnedQuantity > item.sellableQuantity ? ", reste non vendable" : ""})`).join(", ")}</dd>
            </div>
            {carrierReturn.notes ? <div><dt>Note interne</dt><dd>{carrierReturn.notes}</dd></div> : null}
          </dl>
        </article>
      ))}
    </section>
  );
}

function OrderActions({ order, onDetail, onCancel, onCancelAfterShipment }: {
  order: ClientOrder;
  onDetail: () => void;
  onCancel: () => void;
  onCancelAfterShipment: () => void;
}) {
  return (
    <div className="table-card-actions" style={{ justifyContent: "flex-end" }}>
      <button type="button" className="button-secondary button-small" onClick={onDetail}>Détail</button>
      {isCancellable(order) ? <button type="button" className="button-danger button-small" onClick={onCancel}>Annuler la commande</button> : null}
      {isPostShipmentCancellable(order) ? <button type="button" className="button-danger button-small" onClick={onCancelAfterShipment}>Annulation client</button> : null}
    </div>
  );
}

function OrderSection({ title, orders, emptyText, onDetail, onCancel, onCancelAfterShipment }: {
  title: string;
  orders: ClientOrder[];
  emptyText: string;
  onDetail: (order: ClientOrder) => void;
  onCancel: (order: ClientOrder) => void;
  onCancelAfterShipment: (order: ClientOrder) => void;
}) {
  return (
    <section className="card">
      <h2 style={{ marginBottom: "1rem" }}>{title} <span className="badge badge-info">{orders.length}</span></h2>
      {orders.length === 0 ? <p className="muted" style={{ margin: 0 }}>{emptyText}</p> : (
        <div className="responsive-table-container">
          <div className="table-desktop-view table-wrap">
            <table>
              <thead><tr><th>N°</th><th>Client</th><th>Montant</th><th>Statut</th><th>Date</th><th>Actions</th></tr></thead>
              <tbody>{orders.map((order) => (
                <tr key={order.id}>
                  <td><strong>#{order.id}</strong>{hasExchange(order) && order.status === "PENDING" ? <span className="badge badge-warning" style={{ display: "block", marginTop: ".3rem" }}>À reconfirmer</span> : null}</td>
                  <td><strong>{order.customerName}</strong><br /><span className="muted">{order.wilaya} — {order.commune}</span></td>
                  <td><strong>{formatPrice(order.totalAmount)}</strong></td>
                  <td><span className={ORDER_STATUS_BADGES[order.status]}>{ORDER_STATUS_LABELS[order.status]}</span></td>
                  <td>{formatDate(order.createdAt)}</td>
                  <td><OrderActions order={order} onDetail={() => onDetail(order)} onCancel={() => onCancel(order)} onCancelAfterShipment={() => onCancelAfterShipment(order)} /></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="table-cards-view">{orders.map((order) => (
            <article key={order.id} className="table-card">
              <div className="table-card-header"><div className="table-card-title-group"><span className="table-card-id">#{order.id}</span><h3 className="table-card-title">{order.customerName}</h3><span className="muted">{order.wilaya} — {order.commune}</span>{hasExchange(order) && order.status === "PENDING" ? <span className="badge badge-warning">À reconfirmer</span> : null}</div><span className={ORDER_STATUS_BADGES[order.status]}>{ORDER_STATUS_LABELS[order.status]}</span></div>
              <div className="table-card-grid"><div className="table-card-field"><span className="table-card-label">Montant</span><span className="table-card-value table-card-price">{formatPrice(order.totalAmount)}</span></div><div className="table-card-field"><span className="table-card-label">Date</span><span className="table-card-value">{formatDate(order.createdAt)}</span></div></div>
              <OrderActions order={order} onDetail={() => onDetail(order)} onCancel={() => onCancel(order)} onCancelAfterShipment={() => onCancelAfterShipment(order)} />
            </article>
          ))}</div>
        </div>
      )}
    </section>
  );
}

export function OrdersPanel({ currentUserId, initialTodayOrders, initialEarlierOrders, initialEarlierNextCursor }: {
  currentUserId: number;
  initialTodayOrders: ClientOrder[];
  initialEarlierOrders: ClientOrder[];
  initialEarlierNextCursor: number | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [selected, setSelected] = useState<ClientOrder | null>(null);
  const [status, setStatus] = useState<ClientOrder["status"] | "">("");
  const [cancelCandidate, setCancelCandidate] = useState<ClientOrder | null>(null);
  const [cancelAfterShipmentCandidate, setCancelAfterShipmentCandidate] = useState<ClientOrder | null>(null);
  const [actionPending, setActionPending] = useState(false);
  const [actionError, setActionError] = useState("");

  const todayFilters = { limit: PAGE_SIZE, bucket: "today" as const, status: status || undefined };
  const earlierFilters = { limit: PAGE_SIZE, bucket: "earlier" as const, status: status || undefined };
  const useInitialData = status === "";

  const todayQuery = useInfiniteQuery({
    queryKey: orderKeys.list(currentUserId, "COMMERCIAL", todayFilters),
    queryFn: ({ pageParam }) => buildOrderListQueryFn(todayFilters, pageParam)(),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    initialData: useInitialData ? { pages: [{ data: initialTodayOrders, nextCursor: null }], pageParams: [undefined as number | undefined] } : undefined,
    staleTime: 30_000, refetchInterval: 30_000, refetchIntervalInBackground: false, refetchOnWindowFocus: true, refetchOnReconnect: true,
  });
  const earlierQuery = useInfiniteQuery({
    queryKey: orderKeys.list(currentUserId, "COMMERCIAL", earlierFilters),
    queryFn: ({ pageParam }) => buildOrderListQueryFn(earlierFilters, pageParam)(),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    initialData: useInitialData ? { pages: [{ data: initialEarlierOrders, nextCursor: initialEarlierNextCursor }], pageParams: [undefined as number | undefined] } : undefined,
    staleTime: 30_000, refetchInterval: 30_000, refetchIntervalInBackground: false, refetchOnWindowFocus: true, refetchOnReconnect: true,
  });

  const todayOrders = useMemo(() => (todayQuery.data?.pages.flatMap((page) => page.data) ?? []).map(toClientOrder).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [todayQuery.data]);
  const earlierOrders = useMemo(() => (earlierQuery.data?.pages.flatMap((page) => page.data) ?? []).map(toClientOrder).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [earlierQuery.data]);
  const allLoadedOrdersRef = useRef<ClientOrder[]>([]);
  useEffect(() => {
    allLoadedOrdersRef.current = [...todayOrders, ...earlierOrders];
  }, [todayOrders, earlierOrders]);

  const handleDeepLinkOrderId = useCallback(async (orderId: number) => {
    setActionError("");
    const localMatch = allLoadedOrdersRef.current.find((item) => item.id === orderId);
    if (localMatch) {
      setSelected(localMatch);
      return;
    }
    try {
      const response = await fetchJson<{ data: Parameters<typeof toClientOrder>[0] }>(`/api/v1/orders/${orderId}`);
      setSelected(toClientOrder(response.data));
    } catch {
      // Ignore inaccessible or nonexistent order deep-links.
    }
  }, []);

  const closeSelectedModal = useCallback(() => {
    setSelected(null);
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.has("orderId")) {
        params.delete("orderId");
        const nextQuery = params.toString();
        router.replace(nextQuery ? `${pathname}?${nextQuery}` : pathname, { scroll: false });
      }
    }
  }, [pathname, router]);
  const refreshMessage = todayQuery.isFetching || earlierQuery.isFetching ? "Actualisation des commandes…" : "";
  const selectedFinancials = selected ? orderFinancials(selected) : null;

  async function refreshBothSections() {
    await Promise.all([todayQuery.refetch(), earlierQuery.refetch()]);
  }
  async function cancelOrder() {
    if (!cancelCandidate) return;
    setActionPending(true); setActionError("");
    try {
      const response = await fetch(`/api/v1/orders/${cancelCandidate.id}/cancel`, { method: "PATCH" });
      const payload = await response.json().catch(() => null);
      if (!response.ok) { setActionError(readErrorMessage(payload, "La commande n’a pas pu être annulée.")); return; }
      setCancelCandidate(null); setSelected(null);
      await refreshBothSections(); router.refresh();
    } catch { setActionError("Une erreur inattendue est survenue."); } finally { setActionPending(false); }
  }

  async function cancelAfterShipment() {
    if (!cancelAfterShipmentCandidate) return;
    setActionPending(true); setActionError("");
    try {
      const response = await fetch(`/api/v1/orders/${cancelAfterShipmentCandidate.id}/cancel-after-shipment`, { method: "PATCH" });
      const payload = await response.json().catch(() => null);
      if (!response.ok) { setActionError(readErrorMessage(payload, "L’annulation client n’a pas pu être enregistrée.")); return; }
      setCancelAfterShipmentCandidate(null); setSelected(null);
      await refreshBothSections(); router.refresh();
    } catch { setActionError("Une erreur inattendue est survenue."); } finally { setActionPending(false); }
  }

  return <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
    <Suspense fallback={null}>
      <OrderDeepLinkSync onOrderId={handleDeepLinkOrderId} />
    </Suspense>
    {todayQuery.isError || earlierQuery.isError ? <p className="form-error" role="alert">Impossible d’actualiser les commandes.</p> : null}
    {refreshMessage ? <p className="muted" role="status" style={{ margin: 0 }}>{refreshMessage}</p> : null}
    <label className="field" style={{ maxWidth: "320px" }}>
      <span>Statut</span>
      <select aria-label="Filtrer par statut" value={status} onChange={(event) => setStatus(event.target.value as ClientOrder["status"] | "")}>
        <option value="">Tous les statuts</option>
        {ORDER_STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
    <OrderSection title="Commandes d’aujourd’hui" orders={todayOrders} emptyText="Aucune commande aujourd’hui." onDetail={setSelected} onCancel={setCancelCandidate} onCancelAfterShipment={setCancelAfterShipmentCandidate} />
    <OrderSection title="Commandes antérieures" orders={earlierOrders} emptyText="Aucune commande antérieure." onDetail={setSelected} onCancel={setCancelCandidate} onCancelAfterShipment={setCancelAfterShipmentCandidate} />
    {earlierQuery.hasNextPage ? <div className="actions-row"><button type="button" className="button-secondary" onClick={() => earlierQuery.fetchNextPage()} disabled={earlierQuery.isFetchingNextPage}>{earlierQuery.isFetchingNextPage ? "Chargement…" : "Charger plus"}</button></div> : null}

    {cancelCandidate ? <div role="presentation" onClick={() => !actionPending && setCancelCandidate(null)} style={{ position: "fixed", inset: 0, background: "#17203399", display: "grid", placeItems: "center", padding: "1.5rem", zIndex: 2147483647 }}><div role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()} className="card" style={{ maxWidth: "460px", width: "100%" }}><h2>Annuler la commande #{cancelCandidate.id} ?</h2><p className="muted">Cette action est définitive. Les articles d’une commande expédiée ou livrée ne seront pas remis automatiquement en stock.</p>{actionError ? <p className="form-error" role="alert">{actionError}</p> : null}<div className="actions-row" style={{ justifyContent: "flex-end" }}><button type="button" className="button-secondary" disabled={actionPending} onClick={() => setCancelCandidate(null)}>Retour</button><button type="button" className="button-danger" disabled={actionPending} onClick={cancelOrder}>{actionPending ? "Annulation…" : "Annuler la commande"}</button></div></div></div> : null}

    {cancelAfterShipmentCandidate ? <div role="presentation" onClick={() => !actionPending && setCancelAfterShipmentCandidate(null)} style={{ position: "fixed", inset: 0, background: "#17203399", display: "grid", placeItems: "center", padding: "1.5rem", zIndex: 2147483647 }}><div role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()} className="card" style={{ maxWidth: "460px", width: "100%" }}><h2>Annulation client — Commande #{cancelAfterShipmentCandidate.id} ?</h2><p className="muted">Le colis est déjà expédié. Le stock ne sera restauré qu’à sa réception et après inspection.</p>{actionError ? <p className="form-error" role="alert">{actionError}</p> : null}<div className="actions-row" style={{ justifyContent: "flex-end" }}><button type="button" className="button-secondary" disabled={actionPending} onClick={() => setCancelAfterShipmentCandidate(null)}>Retour</button><button type="button" className="button-danger" disabled={actionPending} onClick={cancelAfterShipment}>{actionPending ? "Enregistrement…" : "Enregistrer l’annulation client"}</button></div></div></div> : null}

    {selected ? <div role="presentation" onClick={closeSelectedModal} style={{ position: "fixed", inset: 0, background: "rgba(17, 24, 39, 0.72)", display: "grid", placeItems: "center", padding: "1.25rem", zIndex: 100 }}><div role="dialog" aria-modal="true" aria-label={`Détail de la commande #${selected.id}`} onClick={(event) => event.stopPropagation()} style={{ background: "#fff", borderRadius: "16px", width: "min(100%, 650px)", maxHeight: "88vh", overflowY: "auto", padding: "1.75rem" }}><div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", borderBottom: "1px solid var(--border)", paddingBottom: "1rem" }}><div><p className="eyebrow" style={{ margin: 0 }}>Détail de la commande #{selected.id}</p><h2 style={{ margin: ".25rem 0" }}>{selected.customerName}</h2><p className="muted" style={{ margin: 0 }}>Créée le {formatDateTime(selected.createdAt)}</p></div><span className={ORDER_STATUS_BADGES[selected.status]}>{ORDER_STATUS_LABELS[selected.status]}</span></div><dl className="detail-list" style={{ marginTop: "1rem" }}><div><dt>Téléphone</dt><dd>{selected.customerPhone}</dd></div><div><dt>Adresse</dt><dd>{selected.wilaya} — {selected.commune}</dd></div></dl><div className="table-wrap"><table><thead><tr><th>Produit</th><th>Qté</th><th>P.U.</th><th>Sous-total</th></tr></thead><tbody>{selected.items.map((item) => <tr key={item.id}><td>{item.productName}</td><td>{item.quantity}</td><td>{formatPrice(item.unitPrice)}</td><td>{formatPrice(lineTotal(item.unitPrice, item.quantity))}</td></tr>)}</tbody></table></div><div className="cart-total" style={{ marginTop: "1rem" }}><span>Total</span><span>{formatPrice(selectedFinancials?.total ?? selected.totalAmount)}</span></div>{selectedFinancials?.hasReduction ? <p className="muted">{formatReductionLabel(selectedFinancials.reductionType, selectedFinancials.reductionValue)} : − {formatPrice(selectedFinancials.reductionAmount)}</p> : null}<ExchangeHistory order={selected} /><CarrierReturnHistory order={selected} /><div className="actions-row" style={{ justifyContent: "flex-end", marginTop: "1rem" }}>{isCancellable(selected) ? <button type="button" className="button-danger" onClick={() => setCancelCandidate(selected)}>Annuler la commande</button> : null}{isPostShipmentCancellable(selected) ? <button type="button" className="button-danger" onClick={() => setCancelAfterShipmentCandidate(selected)}>Annulation client</button> : null}<button type="button" className="button-secondary" onClick={closeSelectedModal}>Fermer</button></div></div></div> : null}
  </div>;
}
