"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { SafeUser } from "@/lib/auth/types";
import type { OrderStatus, SafeOrder } from "@/lib/orders/types";

type OrderView = Omit<SafeOrder, "createdAt" | "updatedAt"> & {
  createdAt: string;
  updatedAt: string;
};

type RawOrder = Omit<SafeOrder, "createdAt" | "updatedAt"> & {
  createdAt: string | Date;
  updatedAt: string | Date;
};

type OrderFilters = {
  status: string;
  commercialId: string;
  search: string;
  wilaya: string;
  from: string;
  to: string;
};

type ConfirmState =
  | { kind: "cancel"; order: OrderView }
  | { kind: "ship"; order: OrderView }
  | { kind: "ship-ready" };

const EMPTY_FILTERS: OrderFilters = {
  status: "",
  commercialId: "",
  search: "",
  wilaya: "",
  from: "",
  to: "",
};

const PAGE_SIZE = 50;

const STATUS_ORDER: OrderStatus[] = [
  "CONFIRMED",
  "PREPARING",
  "READY",
  "SHIPPED",
  "DELIVERED",
  "CANCELLED",
];

const STATUS_META: Record<
  OrderStatus,
  { label: string; background: string; color: string; border: string }
> = {
  CONFIRMED: {
    label: "Confirmée",
    background: "#e8eef8",
    color: "#2854c5",
    border: "#c6d5f1",
  },
  PREPARING: {
    label: "En préparation",
    background: "#fff4e0",
    color: "#b25e09",
    border: "#f5d9a8",
  },
  READY: {
    label: "Prête",
    background: "#e6f8ee",
    color: "#087443",
    border: "#b7ebd0",
  },
  SHIPPED: {
    label: "Expédiée",
    background: "#eef0ff",
    color: "#4034a8",
    border: "#cfd3f5",
  },
  DELIVERED: {
    label: "Livrée",
    background: "#e6f7f7",
    color: "#0b6b6b",
    border: "#b6e4e4",
  },
  CANCELLED: {
    label: "Annulée",
    background: "#f2f4f7",
    color: "#667085",
    border: "#d0d5dd",
  },
};

const CANCELLABLE_STATUSES: OrderStatus[] = ["CONFIRMED", "PREPARING", "READY"];

const inputStyle = { margin: 0 } as const;

const selectStyle = {
  width: "100%",
  marginTop: ".35rem",
  padding: ".7rem .75rem",
  border: "1px solid var(--border)",
  borderRadius: "8px",
  background: "white",
  font: "inherit",
} as const;

const overlayStyle = {
  position: "fixed",
  inset: 0,
  background: "#17203399",
  display: "grid",
  placeItems: "center",
  padding: "1.5rem",
  zIndex: 40,
} as const;

const modalStyle = {
  background: "white",
  borderRadius: "14px",
  border: "1px solid var(--border)",
  width: "100%",
  maxWidth: "680px",
  maxHeight: "85vh",
  overflowY: "auto",
  padding: "1.5rem",
  boxShadow: "0 18px 48px #17203333",
} as const;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function normalizeOrder(raw: RawOrder): OrderView {
  return {
    ...raw,
    createdAt: raw.createdAt instanceof Date ? raw.createdAt.toISOString() : String(raw.createdAt),
    updatedAt: raw.updatedAt instanceof Date ? raw.updatedAt.toISOString() : String(raw.updatedAt),
  };
}

function extractOrder(payload: unknown): OrderView | null {
  const record = asRecord(payload);
  if (!record) return null;
  const candidate =
    asRecord(record.data) ??
    asRecord(record.order) ??
    (typeof record.id === "number" ? record : null);
  if (!candidate || typeof candidate.id !== "number") return null;
  return normalizeOrder(candidate as unknown as RawOrder);
}

function extractShipped(payload: unknown): { ids: number[]; count: number | null } {
  const record = asRecord(payload);
  if (!record) return { ids: [], count: null };
  const data = asRecord(record.data);
  const idCandidates = [data?.shippedIds, record.shippedIds, data?.ids, record.ids];
  const found = idCandidates.find((candidate) => Array.isArray(candidate));
  const ids = Array.isArray(found)
    ? found.filter((id): id is number => typeof id === "number")
    : [];
  const countCandidates = [data?.count, data?.shippedCount, record.count, record.shippedCount];
  const count = countCandidates.find(
    (candidate): candidate is number => typeof candidate === "number"
  );
  return { ids, count: count ?? null };
}

function readErrorMessage(payload: unknown, fallback: string) {
  const record = asRecord(payload);
  const error = asRecord(record?.error);
  const message = error?.message ?? record?.message;
  return typeof message === "string" && message.trim() ? message : fallback;
}

function formatDateTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

function formatMoney(value: string) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return `${value} DA`;
  return `${amount.toLocaleString("fr-FR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} DA`;
}

function buildParams(filters: OrderFilters, cursor?: number) {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.commercialId) params.set("commercialId", filters.commercialId);
  const search = filters.search.trim();
  if (search) params.set("search", search);
  const wilaya = filters.wilaya.trim();
  if (wilaya) params.set("wilaya", wilaya);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  params.set("limit", String(PAGE_SIZE));
  if (cursor) params.set("cursor", String(cursor));
  return params;
}

export function AdminOrdersPanel({
  initialOrders,
  initialNextCursor,
  commercials,
}: {
  initialOrders: SafeOrder[];
  initialNextCursor: number | null;
  commercials: SafeUser[];
}) {
  const router = useRouter();

  const [orders, setOrders] = useState<OrderView[]>(() => initialOrders.map(normalizeOrder));
  const [nextCursor, setNextCursor] = useState<number | null>(initialNextCursor);
  const [filters, setFilters] = useState<OrderFilters>(EMPTY_FILTERS);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [detailOrder, setDetailOrder] = useState<OrderView | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [actionPending, setActionPending] = useState(false);
  const [actionError, setActionError] = useState("");
  const [bulkSummary, setBulkSummary] = useState("");
  const [exporting, setExporting] = useState(false);

  async function loadOrders(filters: OrderFilters, cursor?: number) {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/v1/orders?${buildParams(filters, cursor).toString()}`, {
        cache: "no-store",
      });
      const payload: unknown = await response.json().catch(() => null);
      const record = asRecord(payload);
      if (!response.ok) {
        setError(readErrorMessage(payload, "Impossible de charger les commandes."));
        return;
      }
      const rows = Array.isArray(record?.data) ? record.data : [];
      const incoming = rows
        .map((row) => asRecord(row))
        .filter((row): row is Record<string, unknown> => row !== null)
        .map((row) => normalizeOrder(row as unknown as RawOrder));

      setOrders((prev) => (cursor ? [...prev, ...incoming] : incoming));
      const nextPage = record?.nextCursor;
      setNextCursor(typeof nextPage === "number" ? nextPage : null);
    } catch {
      setError("Une erreur inattendue est survenue lors du chargement.");
    } finally {
      setLoading(false);
    }
  }

  function resetFilters() {
    setFilters(EMPTY_FILTERS);
    setBulkSummary("");
    void loadOrders(EMPTY_FILTERS);
  }

  function updateFilter<K extends keyof OrderFilters>(key: K, value: OrderFilters[K]) {
    const next = { ...filters, [key]: value };
    setFilters(next);
    setBulkSummary("");
    void loadOrders(next);
  }

  async function runTransition(orderId: number, action: "cancel" | "ship") {
    setActionPending(true);
    setActionError("");
    try {
      const response = await fetch(`/api/v1/orders/${orderId}/${action}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setActionError(
          readErrorMessage(
            payload,
            action === "cancel"
              ? "La commande n'a pas pu être annulée."
              : "La commande n'a pas pu être expédiée."
          )
        );
        return;
      }

      const updated = extractOrder(payload);
      setConfirmState(null);
      setDetailOrder(null);
      if (updated) {
        setOrders((prev) => prev.map((order) => (order.id === updated.id ? updated : order)));
      }
      setBulkSummary(
        action === "cancel"
          ? `Commande #${orderId} annulée.`
          : `Commande #${orderId} expédiée.`
      );
      await loadOrders(filters);
      router.refresh();
    } catch {
      setActionError("Une erreur inattendue est survenue.");
    } finally {
      setActionPending(false);
    }
  }

  async function runBulkShip() {
    setActionPending(true);
    setActionError("");
    try {
      const response = await fetch("/api/v1/orders/ship-ready", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setActionError(
          readErrorMessage(payload, "Les commandes prêtes n'ont pas pu être expédiées.")
        );
        return;
      }

      const { ids, count } = extractShipped(payload);
      const shipped = count ?? ids.length;
      setConfirmState(null);
      setDetailOrder(null);
      setBulkSummary(
        shipped === 0
          ? "Aucune commande prête à expédier."
          : `${shipped} commande${shipped > 1 ? "s" : ""} expédiée${shipped > 1 ? "s" : ""
          }${ids.length > 0 ? ` (#${ids.join(", #")})` : ""}.`
      );
      await loadOrders(filters);
      router.refresh();
    } catch {
      setActionError("Une erreur inattendue est survenue.");
    } finally {
      setActionPending(false);
    }
  }

  function handleExport() {
    setExporting(true);
    const params = buildParams(filters);
    params.delete("limit");
    const url = `/api/v1/orders/export?${params.toString()}`;
    const link = document.createElement("a");
    link.href = url;
    link.download = "commandes.xlsx";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => setExporting(false), 1500);
  }

  function askCancel(order: OrderView) {
    setDetailOrder(null);
    setActionError("");
    setConfirmState({ kind: "cancel", order });
  }

  function askShip(order: OrderView) {
    setDetailOrder(null);
    setActionError("");
    setConfirmState({ kind: "ship", order });
  }

  function askBulkShip() {
    setDetailOrder(null);
    setActionError("");
    setBulkSummary("");
    setConfirmState({ kind: "ship-ready" });
  }

  const visibleOrders = orders;
  const hasFilters = Object.values(filters).some((value) => value !== "");

  const confirmTitle =
    confirmState?.kind === "cancel"
      ? `Annuler la commande #${confirmState.order.id} ?`
      : confirmState?.kind === "ship"
        ? `Expédier la commande #${confirmState.order.id} ?`
        : "Expédier toutes les commandes prêtes ?";

  const confirmMessage =
    confirmState?.kind === "cancel"
      ? "La commande passera au statut « Annulée ». Cette action est définitive."
      : confirmState?.kind === "ship"
        ? "La commande sera marquée comme remise au transporteur."
        : "Toutes les commandes au statut « Prête » seront marquées comme expédiées.";

  const confirmLabel =
    confirmState?.kind === "cancel"
      ? "Confirmer l'annulation"
      : confirmState?.kind === "ship"
        ? "Confirmer l'expédition"
        : "Expédier les commandes prêtes";

  function confirmAction() {
    if (!confirmState) return;
    if (confirmState.kind === "ship-ready") {
      void runBulkShip();
      return;
    }
    void runTransition(confirmState.order.id, confirmState.kind);
  }

  return (
    <div className="stack" style={{ gap: "1.5rem" }}>
      <section className="card">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            gap: "1rem",
            flexWrap: "wrap",
            alignItems: "flex-start",
          }}
        >
          <div>
            <h2>Commandes ({visibleOrders.length})</h2>
            <p className="muted" style={{ marginBottom: 0 }}>
              Suivi de toutes les commandes, de la confirmation à l&apos;expédition.
              {hasFilters ? " Filtres appliqués." : ""}
            </p>
          </div>
          <div style={{ display: "flex", gap: ".6rem", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={askBulkShip}
              disabled={actionPending || loading}
              style={{ padding: ".55rem .85rem", fontSize: ".88rem" }}
            >
              Expédier toutes les commandes prêtes
            </button>
            <button
              type="button"
              className="button-secondary"
              onClick={handleExport}
              disabled={exporting || loading}
              style={{ padding: ".55rem .85rem", fontSize: ".88rem" }}
            >
              {exporting ? "Préparation de l'export…" : "Exporter (XLS)"}
            </button>
          </div>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
            gap: ".8rem",
            marginTop: "1.2rem",
            alignItems: "end",
          }}
        >
          <label style={{ fontSize: ".82rem", fontWeight: 700 }}>
            Statut
            <select
              value={filters.status}
              onChange={(event) => updateFilter("status", event.target.value)}
              style={selectStyle}
              aria-label="Filtrer par statut"
            >
              <option value="">Tous les statuts</option>
              {STATUS_ORDER.map((status) => (
                <option key={status} value={status}>
                  {STATUS_META[status].label}
                </option>
              ))}
            </select>
          </label>

          <label style={{ fontSize: ".82rem", fontWeight: 700 }}>
            Commercial
            <select
              value={filters.commercialId}
              onChange={(event) => updateFilter("commercialId", event.target.value)}
              style={selectStyle}
              aria-label="Filtrer par commercial"
            >
              <option value="">Tous les commerciaux</option>
              {commercials.map((commercial) => (
                <option key={commercial.id} value={commercial.id}>
                  {commercial.name}
                </option>
              ))}
            </select>
          </label>

          <label style={{ fontSize: ".82rem", fontWeight: 700 }}>
            Du
            <input
              type="date"
              value={filters.from}
              onChange={(event) => updateFilter("from", event.target.value)}
              style={inputStyle}
              aria-label="Date de début"
            />
          </label>

          <label style={{ fontSize: ".82rem", fontWeight: 700 }}>
            Au
            <input
              type="date"
              value={filters.to}
              onChange={(event) => updateFilter("to", event.target.value)}
              style={inputStyle}
              aria-label="Date de fin"
            />
          </label>

          <label style={{ fontSize: ".82rem", fontWeight: 700 }}>
            Client (nom ou téléphone)
            <input
              type="search"
              value={filters.search}
              onChange={(event) => updateFilter("search", event.target.value)}
              placeholder="ex: Ahmed ou 0550…"
              style={inputStyle}
              aria-label="Rechercher un client"
            />
          </label>

          <label style={{ fontSize: ".82rem", fontWeight: 700 }}>
            Wilaya
            <input
              type="search"
              value={filters.wilaya}
              onChange={(event) => updateFilter("wilaya", event.target.value)}
              placeholder="ex: Alger"
              style={inputStyle}
              aria-label="Filtrer par wilaya"
            />
          </label>

          <div style={{ display: "flex", gap: ".6rem", gridColumn: "1 / -1" }}>
            <button
              type="button"
              className="button-secondary"
              onClick={resetFilters}
              disabled={loading}
              style={{ padding: ".55rem 1rem" }}
            >
              Réinitialiser
            </button>
          </div>
        </div>

        {bulkSummary ? (
          <p
            role="status"
            style={{
              marginTop: "1rem",
              marginBottom: 0,
              padding: ".7rem .9rem",
              borderRadius: "10px",
              background: "#e6f8ee",
              border: "1px solid #b7ebd0",
              color: "#087443",
              fontSize: ".9rem",
              fontWeight: 600,
            }}
          >
            {bulkSummary}
          </p>
        ) : null}

        {error ? (
          <p className="form-error" role="alert" style={{ marginTop: ".8rem" }}>
            {error}
          </p>
        ) : null}
      </section>

      <section className="card">
        <div className="responsive-table-container">
          {/* Desktop Table View */}
          <div className="table-desktop-view table-wrap">
            <table>
              <thead>
                <tr>
                  <th>N°</th>
                  <th>Date</th>
                  <th>Client</th>
                  <th>Livraison</th>
                  <th>Commercial</th>
                  <th>Préparateur</th>
                  <th>Total</th>
                  <th>Statut</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleOrders.length === 0 ? (
                  <tr>
                    <td
                      colSpan={9}
                      style={{ textAlign: "center", color: "var(--muted)", padding: "2rem" }}
                    >
                      {loading ? "Chargement des commandes…" : "Aucune commande trouvée."}
                    </td>
                  </tr>
                ) : (
                  visibleOrders.map((order) => {
                    const meta = STATUS_META[order.status];
                    return (
                      <tr key={order.id}>
                        <td>
                          <strong>#{order.id}</strong>
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>{formatDateTime(order.createdAt)}</td>
                        <td>
                          <div style={{ fontWeight: 700 }}>{order.customerName}</div>
                          <div className="muted" style={{ fontSize: ".82rem" }}>
                            {order.customerPhone}
                          </div>
                        </td>
                        <td>
                          {order.wilaya}
                          <div className="muted" style={{ fontSize: ".82rem" }}>
                            {order.commune}
                          </div>
                        </td>
                        <td>{order.commercial?.name ?? "—"}</td>
                        <td>{order.preparedBy?.name ?? "—"}</td>
                        <td style={{ whiteSpace: "nowrap" }}>{formatMoney(order.totalAmount)}</td>
                        <td>
                          <span
                            className="badge"
                            style={{
                              background: meta.background,
                              color: meta.color,
                              border: `1px solid ${meta.border}`,
                              whiteSpace: "nowrap",
                            }}
                          >
                            {meta.label}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: ".4rem", flexWrap: "wrap" }}>
                            <button
                              type="button"
                              className="button-secondary"
                              style={smallButtonStyle}
                              onClick={() => {
                                setActionError("");
                                setDetailOrder(order);
                              }}
                            >
                              Détail
                            </button>
                            {order.status === "READY" ? (
                              <button
                                type="button"
                                style={smallButtonStyle}
                                onClick={() => askShip(order)}
                              >
                                Expédier
                              </button>
                            ) : null}
                            {CANCELLABLE_STATUSES.includes(order.status) ? (
                              <button
                                type="button"
                                className="button-secondary"
                                style={smallButtonStyle}
                                onClick={() => askCancel(order)}
                              >
                                Annuler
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
            {visibleOrders.length === 0 ? (
              <div className="table-cards-empty">
                {loading ? "Chargement des commandes…" : "Aucune commande trouvée."}
              </div>
            ) : (
              visibleOrders.map((order) => {
                const meta = STATUS_META[order.status];
                return (
                  <article key={order.id} className="table-card">
                    <div className="table-card-header">
                      <div className="table-card-title-group">
                        <span className="table-card-id">#{order.id}</span>
                        <h3 className="table-card-title">{order.customerName}</h3>
                        <span className="muted" style={{ fontSize: ".82rem" }}>
                          {order.customerPhone}
                        </span>
                      </div>
                      <span
                        className="badge"
                        style={{
                          background: meta.background,
                          color: meta.color,
                          border: `1px solid ${meta.border}`,
                        }}
                      >
                        {meta.label}
                      </span>
                    </div>

                    <div className="table-card-grid">
                      <div className="table-card-field">
                        <span className="table-card-label">Montant total</span>
                        <span className="table-card-value table-card-price">
                          {formatMoney(order.totalAmount)}
                        </span>
                      </div>
                      <div className="table-card-field">
                        <span className="table-card-label">Date</span>
                        <span className="table-card-value">{formatDateTime(order.createdAt)}</span>
                      </div>
                      <div className="table-card-field">
                        <span className="table-card-label">Livraison</span>
                        <span className="table-card-value">
                          {order.wilaya} · {order.commune}
                        </span>
                      </div>
                      <div className="table-card-field">
                        <span className="table-card-label">Commercial</span>
                        <span className="table-card-value">{order.commercial?.name ?? "—"}</span>
                      </div>
                      <div className="table-card-field">
                        <span className="table-card-label">Préparateur</span>
                        <span className="table-card-value">{order.preparedBy?.name ?? "—"}</span>
                      </div>
                    </div>

                    <div className="table-card-actions">
                      <button
                        type="button"
                        className="button-secondary table-card-btn"
                        onClick={() => {
                          setActionError("");
                          setDetailOrder(order);
                        }}
                      >
                        Détail
                      </button>
                      {order.status === "READY" ? (
                        <button
                          type="button"
                          className="table-card-btn"
                          onClick={() => askShip(order)}
                        >
                          Expédier
                        </button>
                      ) : null}
                      {CANCELLABLE_STATUSES.includes(order.status) ? (
                        <button
                          type="button"
                          className="button-secondary table-card-btn"
                          onClick={() => askCancel(order)}
                        >
                          Annuler
                        </button>
                      ) : null}
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </div>

        {nextCursor ? (
          <div style={{ display: "flex", justifyContent: "center", marginTop: "1.2rem" }}>
            <button
              type="button"
              className="button-secondary"
              onClick={() => void loadOrders(filters, nextCursor)}
              disabled={loading}
            >
              {loading ? "Chargement…" : "Charger plus de commandes"}
            </button>
          </div>
        ) : null}
      </section>

      {detailOrder ? (
        <div style={overlayStyle} role="presentation" onClick={() => setDetailOrder(null)}>
          <div
            style={modalStyle}
            role="dialog"
            aria-modal="true"
            aria-labelledby="order-detail-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: "1rem",
              }}
            >
              <div>
                <h2 id="order-detail-title" style={{ marginBottom: ".35rem" }}>
                  Commande #{detailOrder.id}
                </h2>
                <span
                  className="badge"
                  style={{
                    background: STATUS_META[detailOrder.status].background,
                    color: STATUS_META[detailOrder.status].color,
                    border: `1px solid ${STATUS_META[detailOrder.status].border}`,
                  }}
                >
                  {STATUS_META[detailOrder.status].label}
                </span>
              </div>
              <button
                type="button"
                className="button-secondary"
                style={{ padding: ".45rem .8rem", fontSize: ".85rem" }}
                onClick={() => setDetailOrder(null)}
              >
                Fermer
              </button>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                gap: ".9rem",
                marginTop: "1.3rem",
              }}
            >
              <div>
                <p className="muted" style={labelStyle}>Client</p>
                <p style={valueStyle}>{detailOrder.customerName}</p>
              </div>
              <div>
                <p className="muted" style={labelStyle}>Téléphone</p>
                <p style={valueStyle}>{detailOrder.customerPhone}</p>
              </div>
              <div>
                <p className="muted" style={labelStyle}>Wilaya / Commune</p>
                <p style={valueStyle}>
                  {detailOrder.wilaya} · {detailOrder.commune}
                </p>
              </div>
              <div>
                <p className="muted" style={labelStyle}>Commercial</p>
                <p style={valueStyle}>{detailOrder.commercial?.name ?? "—"}</p>
              </div>
              <div>
                <p className="muted" style={labelStyle}>Préparateur</p>
                <p style={valueStyle}>{detailOrder.preparedBy?.name ?? "—"}</p>
              </div>
              <div>
                <p className="muted" style={labelStyle}>Créée le</p>
                <p style={valueStyle}>{formatDateTime(detailOrder.createdAt)}</p>
              </div>
            </div>

            <div className="responsive-table-container" style={{ marginTop: "1.3rem" }}>
              {/* Desktop Table View */}
              <div className="table-desktop-view table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Produit</th>
                      <th>Qté</th>
                      <th>Prix unitaire</th>
                      <th>Total ligne</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detailOrder.items.map((item) => (
                      <tr key={item.id}>
                        <td>
                          {item.productName}{" "}
                          <span className="muted" style={{ fontSize: ".8rem" }}>
                            #{item.productId}
                          </span>
                        </td>
                        <td>{item.quantity}</td>
                        <td>{formatMoney(item.unitPrice)}</td>
                        <td>{formatMoney(String(Number(item.unitPrice) * item.quantity))}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    {Number(detailOrder.reductionAmount) > 0 ? (
                      <>
                        <tr>
                          <td colSpan={3} style={{ textAlign: "right", fontWeight: 600 }}>
                            Sous-total
                          </td>
                          <td>{formatMoney(detailOrder.subtotalAmount)}</td>
                        </tr>
                        <tr>
                          <td colSpan={3} style={{ textAlign: "right", color: "var(--danger, #dc2626)" }}>
                            Réduction {detailOrder.reductionType === "PERCENTAGE" && detailOrder.reductionValue ? `(${Number(detailOrder.reductionValue)}%)` : ""}
                          </td>
                          <td style={{ color: "var(--danger, #dc2626)", fontWeight: 600 }}>
                            −{formatMoney(detailOrder.reductionAmount)}
                          </td>
                        </tr>
                      </>
                    ) : null}
                    <tr>
                      <td colSpan={3} style={{ textAlign: "right", fontWeight: 700 }}>
                        Total commande
                      </td>
                      <td style={{ fontWeight: 800 }}>{formatMoney(detailOrder.totalAmount)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* Cards View (Mobile / Narrow screens) */}
              <div className="table-cards-view">
                {detailOrder.items.map((item) => (
                  <div key={item.id} className="table-card" style={{ padding: ".85rem 1rem" }}>
                    <div className="table-card-header" style={{ marginBottom: 0 }}>
                      <div className="table-card-title-group">
                        <span className="table-card-id">#{item.productId}</span>
                        <strong style={{ fontSize: "1rem" }}>{item.productName}</strong>
                      </div>
                      <span className="table-card-price">
                        {formatMoney(String(Number(item.unitPrice) * item.quantity))}
                      </span>
                    </div>
                    <div className="table-card-grid" style={{ gridTemplateColumns: "1fr 1fr", padding: ".55rem .75rem" }}>
                      <div className="table-card-field">
                        <span className="table-card-label">Quantité</span>
                        <span className="table-card-value">× {item.quantity}</span>
                      </div>
                      <div className="table-card-field">
                        <span className="table-card-label">Prix unitaire</span>
                        <span className="table-card-value">{formatMoney(item.unitPrice)}</span>
                      </div>
                    </div>
                  </div>
                ))}

                {/* Recap card for totals on mobile */}
                <div className="table-card" style={{ background: "#fafaf8", padding: ".9rem 1rem" }}>
                  {Number(detailOrder.reductionAmount) > 0 ? (
                    <div style={{ display: "grid", gap: ".4rem", marginBottom: ".6rem" }}>
                      <div style={{ display: "flex", justifyContent: "space-between" }}>
                        <span className="muted">Sous-total</span>
                        <span>{formatMoney(detailOrder.subtotalAmount)}</span>
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between", color: "var(--danger, #dc2626)" }}>
                        <span>Réduction {detailOrder.reductionType === "PERCENTAGE" && detailOrder.reductionValue ? `(${Number(detailOrder.reductionValue)}%)` : ""}</span>
                        <span style={{ fontWeight: 600 }}>−{formatMoney(detailOrder.reductionAmount)}</span>
                      </div>
                    </div>
                  ) : null}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: "1px solid var(--border)", paddingTop: ".6rem" }}>
                    <strong style={{ fontSize: "1.05rem" }}>Total commande</strong>
                    <strong style={{ fontSize: "1.15rem", color: "var(--brand)" }}>
                      {formatMoney(detailOrder.totalAmount)}
                    </strong>
                  </div>
                </div>
              </div>
            </div>

            {actionError ? (
              <p className="form-error" role="alert" style={{ marginTop: ".9rem" }}>
                {actionError}
              </p>
            ) : null}

            <div style={{ display: "flex", gap: ".6rem", flexWrap: "wrap", marginTop: "1.3rem" }}>
              {detailOrder.status === "READY" ? (
                <button type="button" onClick={() => askShip(detailOrder)}>
                  Expédier la commande
                </button>
              ) : null}
              {CANCELLABLE_STATUSES.includes(detailOrder.status) ? (
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => askCancel(detailOrder)}
                >
                  Annuler la commande
                </button>
              ) : null}
            </div>

            <p className="muted" style={{ fontSize: ".8rem", marginTop: "1rem", marginBottom: 0 }}>
              Dernière mise à jour : {formatDateTime(detailOrder.updatedAt)}
            </p>
          </div>
        </div>
      ) : null}

      {confirmState ? (
        <div style={overlayStyle} role="presentation">
          <div
            style={{ ...modalStyle, maxWidth: "460px" }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="order-confirm-title"
          >
            <h2 id="order-confirm-title">{confirmTitle}</h2>
            <p className="muted">{confirmMessage}</p>
            {actionError ? (
              <p className="form-error" role="alert">
                {actionError}
              </p>
            ) : null}
            <div style={{ display: "flex", gap: ".6rem", flexWrap: "wrap", marginTop: "1.2rem" }}>
              <button type="button" onClick={confirmAction} disabled={actionPending}>
                {actionPending ? "En cours…" : confirmLabel}
              </button>
              <button
                type="button"
                className="button-secondary"
                onClick={() => setConfirmState(null)}
                disabled={actionPending}
              >
                Retour
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

const smallButtonStyle = { padding: ".35rem .6rem", fontSize: ".82rem" } as const;

const labelStyle = {
  marginBottom: ".15rem",
  fontSize: ".75rem",
  fontWeight: 700,
  letterSpacing: ".05em",
  textTransform: "uppercase",
} as const;

const valueStyle = { margin: 0, fontWeight: 600 } as const;
