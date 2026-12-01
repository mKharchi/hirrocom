"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { orderListQueryOptions } from "@/lib/query/orders";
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
import { getAlgiersDayBoundary } from "@/lib/orders/date";

export function OrdersPanel({
  currentUserId,
  initialOrders,
}: {
  currentUserId: number;
  initialOrders: ClientOrder[];
}) {
  const ordersQuery = useQuery(
    orderListQueryOptions(
      currentUserId,
      "COMMERCIAL",
      { limit: 100 },
      { data: initialOrders, nextCursor: null }
    )
  );
  const orders = (ordersQuery.data?.data ?? initialOrders).map(toClientOrder);
  const [selected, setSelected] = useState<ClientOrder | null>(null);
  const refreshMessage = ordersQuery.isFetching
    ? "Actualisation des commandes…"
    : ordersQuery.dataUpdatedAt
      ? `Dernière mise à jour : ${new Date(ordersQuery.dataUpdatedAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`
      : "";

  const boundary = getAlgiersDayBoundary();
  const todayOrders = useMemo(
    () => orders
      .filter((order) => new Date(order.createdAt) >= boundary)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [orders, boundary]
  );
  const earlierOrders = useMemo(
    () => orders
      .filter((order) => new Date(order.createdAt) < boundary)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [orders, boundary]
  );

  const selectedFinancials = selected ? orderFinancials(selected) : null;

  if (orders.length === 0) {
    return (
      <section className="card">
        <p className="muted" style={{ padding: "2rem", textAlign: "center" }}>
          Aucune commande trouvée.
        </p>
        {ordersQuery.isError ? (
          <p className="form-error" role="alert">
            Impossible d’actualiser les commandes : {ordersQuery.error.message}
          </p>
        ) : null}
        {refreshMessage ? <p className="muted" role="status">{refreshMessage}</p> : null}
      </section>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.75rem" }}>
      {ordersQuery.isError ? (
        <p className="form-error" role="alert">
          Impossible d’actualiser les commandes : {ordersQuery.error.message}
        </p>
      ) : null}
      {refreshMessage ? <p className="muted" role="status" style={{ margin: 0 }}>{refreshMessage}</p> : null}
      {todayOrders.length > 0 ? (
        <section className="card">
          <h2 style={{ marginBottom: "1rem" }}>
            Commandes d’aujourd’hui{" "}
            <span className="badge badge-info">{todayOrders.length}</span>
          </h2>
          <div className="responsive-table-container">
            <div className="table-desktop-view table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>N°</th>
                    <th>Client</th>
                    <th>Montant</th>
                    <th>Statut</th>
                    <th>Date</th>
                    <th>Détail</th>
                  </tr>
                </thead>
                <tbody>
                  {todayOrders.map((order) => (
                    <tr key={order.id}>
                      <td>
                        <strong>#{order.id}</strong>
                        {order.notes ? (
                          <div className="muted" style={{ fontSize: ".78rem", maxWidth: "16rem", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                            {order.notes}
                          </div>
                        ) : null}
                      </td>
                      <td>
                        <strong>{order.customerName}</strong>
                        <br />
                        <span className="muted" style={{ fontSize: "0.8rem" }}>
                          {order.wilaya} — {order.commune}
                        </span>
                      </td>
                      <td><strong style={{ color: "var(--brand)" }}>{formatPrice(order.totalAmount)}</strong></td>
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
              {todayOrders.map((order) => (
                <article key={order.id} className="table-card">
                  <div className="table-card-header">
                    <div className="table-card-title-group">
                      <span className="table-card-id">#{order.id}</span>
                      <h3 className="table-card-title">{order.customerName}</h3>
                      {order.notes ? (
                        <span className="muted" style={{ fontSize: ".8rem", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                          {order.notes}
                        </span>
                      ) : null}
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
        </section>
      ) : null}

      {earlierOrders.length > 0 ? (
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
              <span>Commandes antérieures</span>
              <span className="badge badge-muted">{earlierOrders.length}</span>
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
                    <th>Détail</th>
                  </tr>
                </thead>
                <tbody>
                  {earlierOrders.map((order) => (
                    <tr key={order.id}>
                      <td>
                        <strong>#{order.id}</strong>
                        {order.notes ? (
                          <div className="muted" style={{ fontSize: ".78rem", maxWidth: "16rem", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                            {order.notes}
                          </div>
                        ) : null}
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
              {earlierOrders.map((order) => (
                <article key={order.id} className="table-card">
                  <div className="table-card-header">
                    <div className="table-card-title-group">
                      <span className="table-card-id">#{order.id}</span>
                      <h3 className="table-card-title">{order.customerName}</h3>
                      {order.notes ? (
                        <span className="muted" style={{ fontSize: ".8rem", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                          {order.notes}
                        </span>
                      ) : null}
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

      {/* Detail Modal (read-only for commercial) */}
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
                  style={{ width: "2.1rem", height: "2.1rem", padding: 0, display: "grid", placeItems: "center", borderRadius: "50%", fontSize: "0.9rem" }}
                  onClick={() => setSelected(null)}
                  aria-label="Fermer le détail"
                >
                  ✕
                </button>
              </div>
            </div>

            <dl className="detail-list" style={{ marginTop: "1.2rem" }}>
              <div>
                <dt>Notes / remarques</dt>
                <dd style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                  {selected.notes || "Aucune remarque."}
                </dd>
              </div>
              <div><dt>Téléphone</dt><dd>{selected.customerPhone}</dd></div>
              <div><dt>Wilaya</dt><dd>{selected.wilaya}</dd></div>
              <div><dt>Commune</dt><dd>{selected.commune}</dd></div>
              <div>
                <dt>Commercial</dt>
                <dd>
                  {selected.commercial?.name ?? "—"}
                  {selected.commercialId === currentUserId ? " (vous)" : ""}
                </dd>
              </div>
            </dl>

            <div className="responsive-table-container" style={{ marginTop: "1rem" }}>
              <div className="table-desktop-view table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Produit</th><th>Qté</th><th>P.U.</th><th>Sous-total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selected.items.map((item) => (
                      <tr key={item.id}>
                        <td>
                          {item.productName}
                          <span className="muted" style={{ display: "block", fontSize: "0.75rem" }}>#{item.productReference}</span>
                        </td>
                        <td>{item.quantity}</td>
                        <td>{formatPrice(item.unitPrice)}</td>
                        <td>{formatPrice(lineTotal(item.unitPrice, item.quantity))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="table-cards-view" aria-label="Produits de la commande">
                {selected.items.length > 0 ? (
                  selected.items.map((item) => (
                    <article key={item.id} className="table-card">
                      <div className="table-card-header">
                        <div className="table-card-title-group">
                          <h3 className="table-card-title">{item.productName}</h3>
                          <span className="muted" style={{ fontSize: "0.75rem" }}>
                            Produit #{item.productReference}
                          </span>
                        </div>
                      </div>
                      <div className="table-card-grid">
                        <div className="table-card-field">
                          <span className="table-card-label">Quantité</span>
                          <span className="table-card-value">{item.quantity}</span>
                        </div>
                        <div className="table-card-field">
                          <span className="table-card-label">Prix unitaire</span>
                          <span className="table-card-value">{formatPrice(item.unitPrice)}</span>
                        </div>
                        <div className="table-card-field">
                          <span className="table-card-label">Sous-total</span>
                          <span className="table-card-value table-card-price">
                            {formatPrice(lineTotal(item.unitPrice, item.quantity))}
                          </span>
                        </div>
                      </div>
                    </article>
                  ))
                ) : (
                  <p className="muted">Aucun produit dans cette commande.</p>
                )}
              </div>
            </div>

            <div style={{ display: "grid", gap: "0.35rem", marginTop: "1.2rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: "0.75rem" }}>
                <span className="muted">Sous-total</span>
                <span>{formatPrice(selectedFinancials?.subtotal ?? 0)}</span>
              </div>
              {selectedFinancials?.hasReduction ? (
                <div style={{ display: "flex", justifyContent: "space-between", gap: "0.75rem" }}>
                  <span className="muted">
                    {formatReductionLabel(selectedFinancials.reductionType, selectedFinancials.reductionValue)}
                  </span>
                  <span>− {formatPrice(selectedFinancials.reductionAmount)}</span>
                </div>
              ) : null}
            </div>

            <div className="cart-total" style={{ marginTop: "0.75rem" }}>
              <span>Total à payer</span>
              <span>{formatPrice(selectedFinancials?.total ?? selected.totalAmount)}</span>
            </div>

            <div className="actions-row" style={{ marginTop: "1.4rem", justifyContent: "flex-end" }}>
              <button type="button" className="button-secondary" onClick={() => setSelected(null)}>
                Fermer
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
