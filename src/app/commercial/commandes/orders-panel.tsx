"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ORDER_STATUS_BADGES,
  ORDER_STATUS_LABELS,
  formatDate,
  formatDateTime,
  formatPrice,
  formatReductionLabel,
  lineTotal,
  orderFinancials,
  toClientOrder,
  type ClientOrder,
} from "../order-ui";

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

  const [selected, setSelected] = useState<ClientOrder | null>(null);
  const [error, setError] = useState<string>("");
  const [pendingId, setPendingId] = useState<number | null>(null);

  // Close modal on Escape key
  useEffect(() => {
    if (!selected) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setSelected(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selected]);

  // Combine queue and orders into a unified map
  const allOrdersMap = useMemo(() => {
    const map = new Map<number, ClientOrder>();
    queue.forEach((o) => map.set(o.id, o));
    orders.forEach((o) => map.set(o.id, o));
    return map;
  }, [orders, queue]);

  // 1. Confirmed orders (File d'attente)
  const confirmedOrders = useMemo(() => {
    return Array.from(allOrdersMap.values())
      .filter((o) => o.status === "CONFIRMED")
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt)); // Oldest first
  }, [allOrdersMap]);

  // 2. In preparation orders
  const preparingOrders = useMemo(() => {
    return Array.from(allOrdersMap.values())
      .filter((o) => o.status === "PREPARING")
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [allOrdersMap]);

  // 3. Ready orders
  const readyOrders = useMemo(() => {
    return Array.from(allOrdersMap.values())
      .filter((o) => o.status === "READY")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [allOrdersMap]);

  // 4. Other orders (history: SHIPPED, DELIVERED, CANCELLED)
  const historyOrders = useMemo(() => {
    return Array.from(allOrdersMap.values())
      .filter(
        (o) =>
          o.status === "SHIPPED" ||
          o.status === "DELIVERED" ||
          o.status === "CANCELLED"
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [allOrdersMap]);

  function applyUpdate(updated: ClientOrder) {
    setOrders((prev) => {
      const exists = prev.some((order) => order.id === updated.id);
      if (exists) {
        return prev.map((order) => (order.id === updated.id ? updated : order));
      }
      return updated.commercialId === currentUserId ||
        updated.preparedById === currentUserId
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
    <div style={{ display: "flex", flexDirection: "column", gap: "1.75rem" }}>
      {error ? (
        <p className="form-error" role="alert" style={{ marginBottom: "0.5rem" }}>
          {error}
        </p>
      ) : null}

      {/* SECTION 1: Commandes confirmées (File d'attente) */}
      <section className="card">
        <div className="orders-card-heading">
          <div>
            <h2 style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
              <span>Commandes confirmées</span>
              <span className="queue-count">{confirmedOrders.length}</span>
            </h2>
            <p className="muted" style={{ fontSize: "0.9rem" }}>
              File d&apos;attente des commandes prêtes à être prises en charge pour préparation.
            </p>
          </div>
        </div>

        <div className="responsive-table-container">
          {/* Desktop Table View */}
          <div className="table-desktop-view table-wrap">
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
                {confirmedOrders.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      style={{
                        textAlign: "center",
                        color: "var(--muted)",
                        padding: "2rem",
                      }}
                    >
                      Aucune commande confirmée en attente.
                    </td>
                  </tr>
                ) : (
                  confirmedOrders.map((order) => (
                    <tr key={order.id}>
                      <td>
                        <strong>#{order.id}</strong>
                      </td>
                      <td>
                        <strong>{order.customerName}</strong>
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
                            (Vous)
                          </span>
                        ) : null}
                      </td>
                      <td>
                        <strong style={{ color: "var(--brand)" }}>
                          {formatPrice(order.totalAmount)}
                        </strong>
                      </td>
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
                            {pendingId === order.id ? "En cours…" : "Préparer"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Cards View (Mobile / Narrow screens) */}
          <div className="table-cards-view">
            {confirmedOrders.length === 0 ? (
              <div className="table-cards-empty">
                Aucune commande confirmée en attente.
              </div>
            ) : (
              confirmedOrders.map((order) => (
                <article key={order.id} className="table-card">
                  <div className="table-card-header">
                    <div className="table-card-title-group">
                      <span className="table-card-id">#{order.id}</span>
                      <h3 className="table-card-title">{order.customerName}</h3>
                      <span className="muted" style={{ fontSize: "0.82rem" }}>
                        {order.wilaya} — {order.commune}
                      </span>
                    </div>
                    <span className={ORDER_STATUS_BADGES[order.status]}>
                      {ORDER_STATUS_LABELS[order.status]}
                    </span>
                  </div>

                  <div className="table-card-grid">
                    <div className="table-card-field">
                      <span className="table-card-label">Montant</span>
                      <span className="table-card-value table-card-price">
                        {formatPrice(order.totalAmount)}
                      </span>
                    </div>
                    <div className="table-card-field">
                      <span className="table-card-label">Commercial</span>
                      <span className="table-card-value">
                        {order.commercial?.name ?? "—"}
                        {order.commercialId === currentUserId ? " (vous)" : ""}
                      </span>
                    </div>
                    <div className="table-card-field">
                      <span className="table-card-label">Date</span>
                      <span className="table-card-value">{formatDate(order.createdAt)}</span>
                    </div>
                  </div>

                  <div className="table-card-actions">
                    <button
                      type="button"
                      className="button-secondary table-card-btn"
                      onClick={() => setSelected(order)}
                    >
                      Détail
                    </button>
                    <button
                      type="button"
                      className="table-card-btn"
                      onClick={() => runAction(order, "claim")}
                      disabled={pendingId === order.id}
                    >
                      {pendingId === order.id ? "En cours…" : "Préparer"}
                    </button>
                  </div>
                </article>
              ))
            )}
          </div>
        </div>
      </section>

      {/* SECTION 2: Commandes en préparation */}
      <section className="card">
        <div className="orders-card-heading">
          <div>
            <h2 style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
              <span>Commandes en préparation</span>
              <span className="badge badge-warning">{preparingOrders.length}</span>
            </h2>
            <p className="muted" style={{ fontSize: "0.9rem" }}>
              Commandes actuellement en cours de préparation par vous ou votre équipe.
            </p>
          </div>
        </div>

        <div className="responsive-table-container">
          {/* Desktop Table View */}
          <div className="table-desktop-view table-wrap">
            <table>
              <thead>
                <tr>
                  <th>N°</th>
                  <th>Client</th>
                  <th>Préparateur</th>
                  <th>Montant</th>
                  <th>Date</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {preparingOrders.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      style={{
                        textAlign: "center",
                        color: "var(--muted)",
                        padding: "2rem",
                      }}
                    >
                      Aucune commande en préparation pour le moment.
                    </td>
                  </tr>
                ) : (
                  preparingOrders.map((order) => {
                    const isMyPreparation = order.preparedById === currentUserId;
                    return (
                      <tr key={order.id}>
                        <td>
                          <strong>#{order.id}</strong>
                        </td>
                        <td>
                          <strong>{order.customerName}</strong>
                          <br />
                          <span className="muted" style={{ fontSize: "0.8rem" }}>
                            {order.wilaya} — {order.commune}
                          </span>
                        </td>
                        <td>
                          {order.preparedBy?.name ?? "—"}
                          {isMyPreparation ? (
                            <span
                              className="badge badge-info"
                              style={{ marginLeft: "0.4rem", fontSize: "0.72rem" }}
                            >
                              Vous
                            </span>
                          ) : null}
                        </td>
                        <td>
                          <strong style={{ color: "var(--brand)" }}>
                            {formatPrice(order.totalAmount)}
                          </strong>
                        </td>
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
                            {isMyPreparation ? (
                              <button
                                type="button"
                                className="button-small"
                                style={{ background: "#087443", color: "#fff" }}
                                onClick={() => runAction(order, "ready")}
                                disabled={pendingId === order.id}
                              >
                                {pendingId === order.id ? "En cours…" : "Marquer prête"}
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Cards View (Mobile / Narrow screens) */}
          <div className="table-cards-view">
            {preparingOrders.length === 0 ? (
              <div className="table-cards-empty">
                Aucune commande en préparation pour le moment.
              </div>
            ) : (
              preparingOrders.map((order) => {
                const isMyPreparation = order.preparedById === currentUserId;
                return (
                  <article key={order.id} className="table-card">
                    <div className="table-card-header">
                      <div className="table-card-title-group">
                        <span className="table-card-id">#{order.id}</span>
                        <h3 className="table-card-title">{order.customerName}</h3>
                        <span className="muted" style={{ fontSize: "0.82rem" }}>
                          {order.wilaya} — {order.commune}
                        </span>
                      </div>
                      <span className={ORDER_STATUS_BADGES[order.status]}>
                        {ORDER_STATUS_LABELS[order.status]}
                      </span>
                    </div>

                    <div className="table-card-grid">
                      <div className="table-card-field">
                        <span className="table-card-label">Montant</span>
                        <span className="table-card-value table-card-price">
                          {formatPrice(order.totalAmount)}
                        </span>
                      </div>
                      <div className="table-card-field">
                        <span className="table-card-label">Préparé par</span>
                        <span className="table-card-value">
                          {order.preparedBy?.name ?? "—"}
                          {isMyPreparation ? " (Vous)" : ""}
                        </span>
                      </div>
                      <div className="table-card-field">
                        <span className="table-card-label">Date</span>
                        <span className="table-card-value">{formatDate(order.createdAt)}</span>
                      </div>
                    </div>

                    <div className="table-card-actions">
                      <button
                        type="button"
                        className="button-secondary table-card-btn"
                        onClick={() => setSelected(order)}
                      >
                        Détail
                      </button>
                      {isMyPreparation ? (
                        <button
                          type="button"
                          className="table-card-btn"
                          style={{ background: "#087443", color: "#fff" }}
                          onClick={() => runAction(order, "ready")}
                          disabled={pendingId === order.id}
                        >
                          {pendingId === order.id ? "En cours…" : "Marquer prête"}
                        </button>
                      ) : null}
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </div>
      </section>

      {/* SECTION 3: Commandes prêtes */}
      <section className="card">
        <div className="orders-card-heading">
          <div>
            <h2 style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
              <span>Commandes prêtes</span>
              <span className="badge badge-success">{readyOrders.length}</span>
            </h2>
            <p className="muted" style={{ fontSize: "0.9rem" }}>
              Commandes prêtes, en attente d&apos;expédition par l&apos;administrateur.
            </p>
          </div>
        </div>

        <div className="responsive-table-container">
          {/* Desktop Table View */}
          <div className="table-desktop-view table-wrap">
            <table>
              <thead>
                <tr>
                  <th>N°</th>
                  <th>Client</th>
                  <th>Préparateur</th>
                  <th>Montant</th>
                  <th>Date</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {readyOrders.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      style={{
                        textAlign: "center",
                        color: "var(--muted)",
                        padding: "2rem",
                      }}
                    >
                      Aucune commande prête pour le moment.
                    </td>
                  </tr>
                ) : (
                  readyOrders.map((order) => (
                    <tr key={order.id}>
                      <td>
                        <strong>#{order.id}</strong>
                      </td>
                      <td>
                        <strong>{order.customerName}</strong>
                        <br />
                        <span className="muted" style={{ fontSize: "0.8rem" }}>
                          {order.wilaya} — {order.commune}
                        </span>
                      </td>
                      <td>
                        {order.preparedBy?.name ?? "—"}
                        {order.preparedById === currentUserId ? (
                          <span
                            className="badge badge-info"
                            style={{ marginLeft: "0.4rem", fontSize: "0.72rem" }}
                          >
                            Vous
                          </span>
                        ) : null}
                      </td>
                      <td>
                        <strong style={{ color: "var(--brand)" }}>
                          {formatPrice(order.totalAmount)}
                        </strong>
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

          {/* Cards View (Mobile / Narrow screens) */}
          <div className="table-cards-view">
            {readyOrders.length === 0 ? (
              <div className="table-cards-empty">
                Aucune commande prête pour le moment.
              </div>
            ) : (
              readyOrders.map((order) => (
                <article key={order.id} className="table-card">
                  <div className="table-card-header">
                    <div className="table-card-title-group">
                      <span className="table-card-id">#{order.id}</span>
                      <h3 className="table-card-title">{order.customerName}</h3>
                      <span className="muted" style={{ fontSize: "0.82rem" }}>
                        {order.wilaya} — {order.commune}
                      </span>
                    </div>
                    <span className={ORDER_STATUS_BADGES[order.status]}>
                      {ORDER_STATUS_LABELS[order.status]}
                    </span>
                  </div>

                  <div className="table-card-grid">
                    <div className="table-card-field">
                      <span className="table-card-label">Montant</span>
                      <span className="table-card-value table-card-price">
                        {formatPrice(order.totalAmount)}
                      </span>
                    </div>
                    <div className="table-card-field">
                      <span className="table-card-label">Préparateur</span>
                      <span className="table-card-value">
                        {order.preparedBy?.name ?? "—"}
                        {order.preparedById === currentUserId ? " (Vous)" : ""}
                      </span>
                    </div>
                    <div className="table-card-field">
                      <span className="table-card-label">Date</span>
                      <span className="table-card-value">{formatDate(order.createdAt)}</span>
                    </div>
                  </div>

                  <div className="table-card-actions">
                    <button
                      type="button"
                      className="button-secondary table-card-btn"
                      onClick={() => setSelected(order)}
                    >
                      Détail
                    </button>
                  </div>
                </article>
              ))
            )}
          </div>
        </div>
      </section>

      {/* SECTION 4: Historique des commandes (Expédiées, Livrées, Annulées) */}
      {historyOrders.length > 0 ? (
        <details className="card" style={{ cursor: "pointer" }}>
          <summary
            style={{
              fontWeight: 750,
              fontSize: "1.05rem",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              outline: "none",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
              <span>Historique des commandes</span>
              <span className="badge badge-muted">{historyOrders.length}</span>
            </div>
            <span className="muted" style={{ fontSize: "0.82rem", fontWeight: "normal" }}>
              (Expédiées, livrées et annulées — cliquer pour déplier)
            </span>
          </summary>

          <div className="responsive-table-container" style={{ marginTop: "1rem" }}>
            <div className="table-desktop-view table-wrap">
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
                  {historyOrders.map((order) => (
                    <tr key={order.id}>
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
                  ))}
                </tbody>
              </table>
            </div>

            <div className="table-cards-view">
              {historyOrders.map((order) => (
                <article key={order.id} className="table-card">
                  <div className="table-card-header">
                    <div className="table-card-title-group">
                      <span className="table-card-id">#{order.id}</span>
                      <h3 className="table-card-title">{order.customerName}</h3>
                    </div>
                    <span className={ORDER_STATUS_BADGES[order.status]}>
                      {ORDER_STATUS_LABELS[order.status]}
                    </span>
                  </div>
                  <div className="table-card-grid">
                    <div className="table-card-field">
                      <span className="table-card-label">Montant</span>
                      <span className="table-card-value table-card-price">
                        {formatPrice(order.totalAmount)}
                      </span>
                    </div>
                    <div className="table-card-field">
                      <span className="table-card-label">Date</span>
                      <span className="table-card-value">{formatDate(order.createdAt)}</span>
                    </div>
                  </div>
                  <div className="table-card-actions">
                    <button
                      type="button"
                      className="button-secondary table-card-btn"
                      onClick={() => setSelected(order)}
                    >
                      Détail
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </details>
      ) : null}

      {/* POP-UP MODAL CARD FOR ORDER DETAILS (on top with z-index, dark backdrop and shadow) */}
      {selected ? (
        <div
          role="presentation"
          onClick={() => setSelected(null)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(17, 24, 39, 0.72)",
            backdropFilter: "blur(3px)",
            WebkitBackdropFilter: "blur(3px)",
            display: "grid",
            placeItems: "center",
            padding: "1.25rem",
            zIndex: 100,
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="order-modal-title"
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "#ffffff",
              borderRadius: "16px",
              border: "1px solid var(--border)",
              width: "min(100%, 650px)",
              maxHeight: "88vh",
              overflowY: "auto",
              padding: "1.75rem",
              boxShadow: "0 24px 64px rgba(0, 0, 0, 0.45)",
              position: "relative",
              zIndex: 101,
            }}
          >
            {/* Modal Header */}
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: "1rem",
                borderBottom: "1px solid var(--border)",
                paddingBottom: "1rem",
              }}
            >
              <div>
                <p className="eyebrow" style={{ margin: 0 }}>
                  Détail de la commande #{selected.id}
                </p>
                <h2 id="order-modal-title" style={{ margin: "0.25rem 0 0.35rem", fontSize: "1.35rem" }}>
                  {selected.customerName}
                </h2>
                <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
                  Créée le {formatDateTime(selected.createdAt)}
                </p>
              </div>

              <div style={{ display: "flex", gap: "0.6rem", alignItems: "center" }}>
                <span className={ORDER_STATUS_BADGES[selected.status]}>
                  {ORDER_STATUS_LABELS[selected.status]}
                </span>
                <button
                  type="button"
                  className="button-secondary"
                  style={{
                    width: "2.1rem",
                    height: "2.1rem",
                    padding: 0,
                    display: "grid",
                    placeItems: "center",
                    borderRadius: "50%",
                    fontSize: "0.9rem",
                  }}
                  onClick={() => setSelected(null)}
                  aria-label="Fermer le détail"
                  title="Fermer"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Client & Metadata Grid */}
            <dl className="detail-list" style={{ marginTop: "1.2rem" }}>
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

            {/* Products in this order */}
            <div className="responsive-table-container" style={{ marginTop: "1rem" }}>
              <div className="table-desktop-view table-wrap">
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

              <div className="table-cards-view">
                {selected.items.map((item) => (
                  <div key={item.id} className="table-card" style={{ padding: ".75rem .85rem" }}>
                    <div className="table-card-header" style={{ marginBottom: 0 }}>
                      <div className="table-card-title-group">
                        <span className="table-card-id">#{item.productId}</span>
                        <strong style={{ fontSize: ".95rem" }}>{item.productName}</strong>
                      </div>
                      <span className="table-card-price">
                        {formatPrice(lineTotal(item.unitPrice, item.quantity))}
                      </span>
                    </div>
                    <div className="table-card-grid" style={{ gridTemplateColumns: "1fr 1fr", padding: ".45rem .65rem" }}>
                      <div className="table-card-field">
                        <span className="table-card-label">Quantité</span>
                        <span className="table-card-value">× {item.quantity}</span>
                      </div>
                      <div className="table-card-field">
                        <span className="table-card-label">Prix unitaire</span>
                        <span className="table-card-value">{formatPrice(item.unitPrice)}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Financials */}
            <div style={{ display: "grid", gap: "0.35rem", marginTop: "1.2rem" }}>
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

            <div className="cart-total" style={{ marginTop: "0.75rem" }}>
              <span>Total à payer</span>
              <span>
                {formatPrice(selectedFinancials?.total ?? selected.totalAmount)}
              </span>
            </div>

            {selected.status === "PREPARING" &&
            selected.preparedById !== currentUserId ? (
              <p className="muted" style={{ fontSize: "0.85rem", marginTop: "0.8rem" }}>
                Cette commande est actuellement en cours de préparation par{" "}
                <strong>{selected.preparedBy?.name ?? "un autre commercial"}</strong>.
              </p>
            ) : null}

            {/* Modal Actions */}
            <div className="actions-row" style={{ marginTop: "1.4rem", justifyContent: "space-between" }}>
              <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
                {selected.status === "CONFIRMED" ? (
                  <button
                    type="button"
                    onClick={() => runAction(selected, "claim")}
                    disabled={selectedPending}
                  >
                    {selectedPending ? "En cours…" : "Prendre en préparation"}
                  </button>
                ) : null}

                {selected.status === "PREPARING" &&
                selected.preparedById === currentUserId ? (
                  <button
                    type="button"
                    style={{ background: "#087443", color: "#fff" }}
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

              <button
                type="button"
                className="button-secondary"
                onClick={() => setSelected(null)}
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
