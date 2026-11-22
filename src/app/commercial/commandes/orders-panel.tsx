"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { OrderStatus } from "@/lib/orders/types";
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

type Tab = "mine" | "queue";
type OrderAction = "claim" | "ready" | "cancel";

const ACTION_ERRORS: Record<OrderAction, string> = {
  claim: "Impossible de prendre cette commande en préparation.",
  ready: "Impossible de marquer cette commande comme prête.",
  cancel: "Impossible d'annuler cette commande.",
};

export function OrdersPanel({
  currentUserId,
  initialOrders,
  initialQueue,
}: {
  currentUserId: number;
  initialOrders: ClientOrder[];
  initialQueue: ClientOrder[];
}) {
  const router = useRouter();

  const [orders, setOrders] = useState<ClientOrder[]>(initialOrders);
  const [queue, setQueue] = useState<ClientOrder[]>(initialQueue);

  const [tab, setTab] = useState<Tab>("mine");
  const [statusFilter, setStatusFilter] = useState<"ALL" | OrderStatus>("ALL");
  const [selected, setSelected] = useState<ClientOrder | null>(null);
  const [error, setError] = useState<string>("");
  const [pendingId, setPendingId] = useState<number | null>(null);

  const visibleOrders = useMemo(
    () =>
      statusFilter === "ALL"
        ? orders
        : orders.filter((order) => order.status === statusFilter),
    [orders, statusFilter]
  );

  const sortedQueue = useMemo(
    () =>
      [...queue].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [queue]
  );

  function applyUpdate(updated: ClientOrder) {
    setOrders((prev) => {
      const exists = prev.some((order) => order.id === updated.id);
      if (exists) {
        return prev.map((order) => (order.id === updated.id ? updated : order));
      }
      return updated.commercialId === currentUserId || updated.preparedById === currentUserId
        ? [updated, ...prev]
        : prev;
    });

    setQueue((prev) => {
      if (updated.status === "CONFIRMED") {
        const exists = prev.some((order) => order.id === updated.id);
        return exists
          ? prev.map((order) => (order.id === updated.id ? updated : order))
          : [updated, ...prev];
      }
      return prev.filter((order) => order.id !== updated.id);
    });

    setSelected((prev) => (prev && prev.id === updated.id ? updated : prev));
  }

  async function runAction(order: ClientOrder, action: OrderAction) {
    if (
      action === "cancel" &&
      !window.confirm(
        `Annuler la commande #${order.id} de ${order.customerName} ?`
      )
    ) {
      return;
    }

    setError("");
    setPendingId(order.id);

    try {
      const response = await fetch(`/api/v1/orders/${order.id}/${action}`, {
        method: "PATCH",
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        setError(payload?.error?.message ?? ACTION_ERRORS[action]);
        return;
      }

      applyUpdate(toClientOrder(payload?.data ?? payload));
      router.refresh();
    } catch {
      setError("Une erreur inattendue est survenue. Veuillez réessayer.");
    } finally {
      setPendingId(null);
    }
  }

  const selectedPending = selected !== null && pendingId === selected.id;
  const selectedFinancials = selected ? orderFinancials(selected) : null;

  return (
    <div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "1rem",
          marginBottom: "1.25rem",
        }}
      >
        <div className="admin-nav" style={{ margin: 0, flex: 1 }}>
          <button
            type="button"
            className={`admin-nav-link ${
              tab === "mine" ? "admin-nav-link-active" : ""
            }`}
            onClick={() => setTab("mine")}
            aria-pressed={tab === "mine"}
          >
            Mes commandes ({orders.length})
          </button>
          <button
            type="button"
            className={`admin-nav-link ${
              tab === "queue" ? "admin-nav-link-active" : ""
            }`}
            onClick={() => setTab("queue")}
            aria-pressed={tab === "queue"}
          >
            File d&apos;attente ({sortedQueue.length})
          </button>
        </div>

        {tab === "mine" ? (
          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as "ALL" | OrderStatus)
            }
            style={{
              padding: "0.5rem 0.8rem",
              borderRadius: "8px",
              border: "1px solid var(--border)",
              width: "auto",
            }}
            aria-label="Filtrer par statut"
          >
            <option value="ALL">Tous les statuts</option>
            {ORDER_STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        ) : null}
      </div>

      {error ? (
        <p className="form-error" role="alert" style={{ marginBottom: "1rem" }}>
          {error}
        </p>
      ) : null}

      <div className="orders-grid">
        <section className="card">
          {tab === "mine" ? (
            <>
              <h2>Mes commandes</h2>
              <p className="muted" style={{ fontSize: "0.9rem" }}>
                Suivez les commandes que vous avez enregistrées et leur avancement.
              </p>

              <div className="table-wrap" style={{ marginTop: "1rem" }}>
                <table>
                  <thead>
                    <tr>
                      <th>N°</th>
                      <th>Client</th>
                      <th>Montant</th>
                      <th>Statut</th>
                      <th>Date</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleOrders.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          style={{
                            textAlign: "center",
                            color: "var(--muted)",
                            padding: "2rem",
                          }}
                        >
                          Aucune commande pour ce filtre.
                        </td>
                      </tr>
                    ) : (
                      visibleOrders.map((order) => (
                        <tr
                          key={order.id}
                          className={
                            selected?.id === order.id ? "order-row-selected" : ""
                          }
                        >
                          <td>
                            <strong>#{order.id}</strong>
                          </td>
                          <td>
                            {order.customerName}
                            <br />
                            <span className="muted" style={{ fontSize: "0.8rem" }}>
                              {order.customerPhone}
                            </span>
                          </td>
                          <td>{formatPrice(order.totalAmount)}</td>
                          <td>
                            <span className={ORDER_STATUS_BADGES[order.status]}>
                              {ORDER_STATUS_LABELS[order.status]}
                            </span>
                          </td>
                          <td>{formatDate(order.createdAt)}</td>
                          <td>
                            <button
                              type="button"
                              className="button-secondary button-small"
                              onClick={() => setSelected(order)}
                            >
                              Détail
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <>
              <h2>File d&apos;attente de préparation</h2>
              <p className="muted" style={{ fontSize: "0.9rem" }}>
                Toutes les commandes confirmées, y compris celles des autres
                commerciaux. Prenez-en une en charge pour commencer la préparation.
              </p>

              <div className="table-wrap" style={{ marginTop: "1rem" }}>
                <table>
                  <thead>
                    <tr>
                      <th>N°</th>
                      <th>Client</th>
                      <th>Commercial</th>
                      <th>Montant</th>
                      <th>Date</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedQueue.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          style={{
                            textAlign: "center",
                            color: "var(--muted)",
                            padding: "2rem",
                          }}
                        >
                          Aucune commande en attente de préparation.
                        </td>
                      </tr>
                    ) : (
                      sortedQueue.map((order) => (
                        <tr
                          key={order.id}
                          className={
                            selected?.id === order.id ? "order-row-selected" : ""
                          }
                        >
                          <td>
                            <strong>#{order.id}</strong>
                          </td>
                          <td>
                            {order.customerName}
                            <br />
                            <span className="muted" style={{ fontSize: "0.8rem" }}>
                              {order.wilaya} — {order.commune}
                            </span>
                          </td>
                          <td>
                            {order.commercial?.name ?? "—"}
                            {order.commercialId === currentUserId ? (
                              <span
                                className="muted"
                                style={{ display: "block", fontSize: "0.8rem" }}
                              >
                                Vous
                              </span>
                            ) : null}
                          </td>
                          <td>{formatPrice(order.totalAmount)}</td>
                          <td>{formatDate(order.createdAt)}</td>
                          <td>
                            <div style={{ display: "flex", gap: "0.4rem" }}>
                              <button
                                type="button"
                                className="button-secondary button-small"
                                onClick={() => setSelected(order)}
                              >
                                Détail
                              </button>
                              <button
                                type="button"
                                className="button-small"
                                onClick={() => runAction(order, "claim")}
                                disabled={pendingId === order.id}
                              >
                                {pendingId === order.id
                                  ? "En cours…"
                                  : "Préparer"}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>

        <aside className="card order-detail" aria-label="Détail de la commande">
          {selected === null ? (
            <>
              <h2>Détail de la commande</h2>
              <p className="muted">
                Sélectionnez une commande dans la liste pour afficher son contenu,
                les informations du client et les actions disponibles.
              </p>
            </>
          ) : (
            <>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  gap: "0.75rem",
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <p className="eyebrow" style={{ margin: 0 }}>
                    Commande #{selected.id}
                  </p>
                  <h2 style={{ margin: "0.25rem 0 0" }}>
                    {selected.customerName}
                  </h2>
                  <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
                    Créée le {formatDateTime(selected.createdAt)}
                  </p>
                </div>
                <span className={ORDER_STATUS_BADGES[selected.status]}>
                  {ORDER_STATUS_LABELS[selected.status]}
                </span>
              </div>

              <dl className="detail-list">
                <div>
                  <dt>Téléphone</dt>
                  <dd>{selected.customerPhone}</dd>
                </div>
                <div>
                  <dt>Wilaya</dt>
                  <dd>{selected.wilaya}</dd>
                </div>
                <div>
                  <dt>Commune</dt>
                  <dd>{selected.commune}</dd>
                </div>
                <div>
                  <dt>Commercial</dt>
                  <dd>
                    {selected.commercial?.name ?? "—"}
                    {selected.commercialId === currentUserId ? " (vous)" : ""}
                  </dd>
                </div>
                <div>
                  <dt>Préparée par</dt>
                  <dd>{selected.preparedBy?.name ?? "Non attribuée"}</dd>
                </div>
              </dl>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Produit</th>
                      <th>Qté</th>
                      <th>P.U.</th>
                      <th>Sous-total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selected.items.map((item) => (
                      <tr key={item.id}>
                        <td>
                          {item.productName}
                          <span
                            className="muted"
                            style={{ display: "block", fontSize: "0.75rem" }}
                          >
                            #{item.productId}
                          </span>
                        </td>
                        <td>{item.quantity}</td>
                        <td>{formatPrice(item.unitPrice)}</td>
                        <td>
                          {formatPrice(lineTotal(item.unitPrice, item.quantity))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div style={{ display: "grid", gap: "0.35rem" }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: "0.75rem",
                  }}
                >
                  <span className="muted">Sous-total</span>
                  <span>{formatPrice(selectedFinancials?.subtotal ?? 0)}</span>
                </div>

                {selectedFinancials?.hasReduction ? (
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: "0.75rem",
                    }}
                  >
                    <span className="muted">
                      {formatReductionLabel(
                        selectedFinancials.reductionType,
                        selectedFinancials.reductionValue
                      )}
                    </span>
                    <span>− {formatPrice(selectedFinancials.reductionAmount)}</span>
                  </div>
                ) : null}
              </div>

              <div className="cart-total">
                <span>Total à payer</span>
                <span>
                  {formatPrice(selectedFinancials?.total ?? selected.totalAmount)}
                </span>
              </div>

              {selected.status === "PREPARING" &&
              selected.preparedById !== currentUserId ? (
                <p className="muted" style={{ fontSize: "0.85rem" }}>
                  Cette commande est en cours de préparation par{" "}
                  {selected.preparedBy?.name ?? "un autre commercial"}.
                </p>
              ) : null}

              <div className="actions-row" style={{ marginTop: "1rem" }}>
                {selected.status === "CONFIRMED" ? (
                  <button
                    type="button"
                    onClick={() => runAction(selected, "claim")}
                    disabled={selectedPending}
                  >
                    {selectedPending ? "En cours…" : "Préparer"}
                  </button>
                ) : null}

                {selected.status === "PREPARING" &&
                selected.preparedById === currentUserId ? (
                  <button
                    type="button"
                    onClick={() => runAction(selected, "ready")}
                    disabled={selectedPending}
                  >
                    {selectedPending ? "En cours…" : "Marquer prête"}
                  </button>
                ) : null}

                {selected.status === "CONFIRMED" &&
                selected.commercialId === currentUserId ? (
                  <button
                    type="button"
                    className="button-secondary button-danger"
                    onClick={() => runAction(selected, "cancel")}
                    disabled={selectedPending}
                  >
                    Annuler la commande
                  </button>
                ) : null}
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
