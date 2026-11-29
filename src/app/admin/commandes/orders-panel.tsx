"use client";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Fragment, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { OrderCatalogue } from "@/app/components/order-catalogue";
import { OrderCart } from "@/app/components/order-cart";
import type { SafeUser, UserRole } from "@/lib/auth/types";
import {
  addToCart,
  calculatePreviewSubtotal,
  computeOrderReduction,
  decrementCartLine,
  formatOrderAmount,
  formatReductionLabel,
  getReductionFieldError,
  incrementCartLine,
  normalizeReductionAmountInput,
  removeFromCart,
  setCartLineQuantity,
  type CartLine,
} from "@/lib/orders/cart";
import type { SafeOrder } from "@/lib/orders/types";
import type { SafeProduct } from "@/lib/products/types";
import { buildOrderListQueryFn } from "@/lib/query/orders";
import { orderKeys, productKeys } from "@/lib/query/keys";
import { STATUS_META, STATUS_ORDER, CANCELLABLE_STATUSES } from "@/lib/orders/status-meta";
import { ALGERIA_WILAYAS, getCommunesForWilaya } from "@/lib/geo/algeria";
import { getAlgiersDayBoundary } from "@/lib/orders/date";

type OrderView = Omit<SafeOrder, "createdAt" | "updatedAt"> & {
  createdAt: string;
  updatedAt: string;
};

type RawOrder = Omit<SafeOrder, "createdAt" | "updatedAt"> & {
  createdAt: string | Date;
  updatedAt: string | Date;
};

type OrderFilters = {
  status: SafeOrder["status"] | "";
  commercialId: string;
  search: string;
  wilaya: string;
  from: string;
  to: string;
};

type ConfirmState =
  | { kind: "cancel"; order: OrderView }
  | { kind: "confirm"; order: OrderView }
  | { kind: "edit-bon"; order: OrderView }
  | { kind: "ship"; order: OrderView }
  | { kind: "prepare"; order: OrderView }
  | { kind: "ready"; order: OrderView }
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
  return formatOrderAmount(value);
}

function extractFirstValidationError(details: Record<string, unknown> | null): string | null {
  if (!details) return null;
  const fieldErrors = asRecord(details.fieldErrors);
  if (fieldErrors) {
    for (const messages of Object.values(fieldErrors)) {
      if (Array.isArray(messages) && typeof messages[0] === "string" && messages[0].trim()) {
        return messages[0];
      }
    }
  }
  const formErrors = details.formErrors;
  if (Array.isArray(formErrors) && typeof formErrors[0] === "string" && formErrors[0].trim()) {
    return formErrors[0];
  }
  return null;
}

function readCreateOrderError(
  status: number,
  payload: unknown,
  productsById: ReadonlyMap<number, SafeProduct>
): string {
  const record = asRecord(payload);
  const error = asRecord(record?.error);
  const details = asRecord(error?.details);

  if (status === 409) {
    const productIds = Array.isArray(details?.productIds)
      ? details.productIds.filter((id): id is number => typeof id === "number")
      : [];
    if (productIds.length > 0) {
      const labels = productIds.map((id) => {
        const product = productsById.get(id);
        return product ? `${product.name} (#${id})` : `#${id}`;
      });
      return `Un ou plusieurs produits ne sont plus disponibles : ${labels.join(", ")}.`;
    }
  }

  const fieldMessage = extractFirstValidationError(details);
  if (fieldMessage) return fieldMessage;

  return readErrorMessage(payload, "La commande n'a pas pu être créée.");
}

function buildParams(filters: OrderFilters, cursor?: number, bucket?: "today" | "earlier") {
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
  if (bucket) params.set("bucket", bucket);
  return params;
}

export function AdminOrdersPanel({
  userId,
  initialOrders,
  initialNextCursor,
  commercials,
  owners,
  userRole,
  canCreateOrder,
  canExport,
  canBulkShip,
}: {
  userId: number;
  initialOrders: SafeOrder[];
  initialNextCursor: number | null;
  commercials: SafeUser[];
  owners?: SafeUser[];
  userRole: UserRole;
  canCreateOrder: boolean;
  canExport: boolean;
  canBulkShip: boolean;
}) {
  const router = useRouter();
  const ownerOptions = owners ?? commercials;

  const [filters, setFilters] = useState<OrderFilters>(EMPTY_FILTERS);

  const [detailOrder, setDetailOrder] = useState<OrderView | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [actionPending, setActionPending] = useState(false);
  const [actionError, setActionError] = useState("");
  const [confirmationBonNumber, setConfirmationBonNumber] = useState("");
  const [bulkSummary, setBulkSummary] = useState("");
  const [exporting, setExporting] = useState(false);

  // Order creation form state
  const [showCreateForm, setShowCreateForm] = useState(false);

  const boundary = getAlgiersDayBoundary();
  const initialHasNoFilters = Object.values(filters).every((value) => value === "");
  const initialToday = initialOrders
    .filter((order) => new Date(order.createdAt) >= boundary)
    .map((order) => normalizeOrder(order));
  const initialEarlier = initialOrders
    .filter((order) => new Date(order.createdAt) < boundary)
    .map((order) => normalizeOrder(order));

  const todayQuery = useInfiniteQuery({
    queryKey: orderKeys.list(userId, userRole, { ...filters, limit: PAGE_SIZE, bucket: "today" }),
    queryFn: ({ pageParam }) => buildOrderListQueryFn({ ...filters, bucket: "today" }, pageParam)(),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    initialData: initialHasNoFilters
      ? {
        pages: [{ data: initialToday, nextCursor: null }],
        pageParams: [undefined as number | undefined],
      }
      : undefined,
    staleTime: 30_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });

  const earlierQuery = useInfiniteQuery({
    queryKey: orderKeys.list(userId, userRole, { ...filters, limit: PAGE_SIZE, bucket: "earlier" }),
    queryFn: ({ pageParam }) => buildOrderListQueryFn({ ...filters, bucket: "earlier" }, pageParam)(),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    initialData: initialHasNoFilters
      ? {
        pages: [{ data: initialEarlier, nextCursor: initialNextCursor }],
        pageParams: [undefined as number | undefined],
      }
      : undefined,
    staleTime: 30_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });

  const todayOrders = (todayQuery.data?.pages.flatMap((page) => page.data) ?? []).map((order) =>
    normalizeOrder(order as unknown as RawOrder)
  );
  const earlierOrders = (earlierQuery.data?.pages.flatMap((page) => page.data) ?? []).map((order) =>
    normalizeOrder(order as unknown as RawOrder)
  );
  const orders = [...todayOrders, ...earlierOrders];
  const loading = todayQuery.isPending || earlierQuery.isPending;
  const error = todayQuery.error instanceof Error
    ? todayQuery.error.message
    : earlierQuery.error instanceof Error
      ? earlierQuery.error.message
      : "";
  const nextCursor = earlierQuery.data?.pages.at(-1)?.nextCursor ?? null;
  const refreshMessage = (todayQuery.isFetching || earlierQuery.isFetching) && !loading
    ? "Actualisation des commandes…"
    : Math.max(todayQuery.dataUpdatedAt, earlierQuery.dataUpdatedAt)
      ? `Dernière mise à jour : ${formatDateTime(new Date(Math.max(todayQuery.dataUpdatedAt, earlierQuery.dataUpdatedAt)).toISOString())}`
      : "";

  async function refreshBothSections() {
    await Promise.all([todayQuery.refetch(), earlierQuery.refetch()]);
  }

  function resetFilters() {
    setFilters(EMPTY_FILTERS);
    setBulkSummary("");
  }

  function updateFilter<K extends keyof OrderFilters>(key: K, value: OrderFilters[K]) {
    const next = { ...filters, [key]: value };
    setFilters(next);
    setBulkSummary("");
  }

  async function runBonNumberEdit(orderId: number) {
    setActionPending(true);
    setActionError("");
    try {
      const response = await fetch(`/api/v1/orders/${orderId}/bon-number`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bonNumber: confirmationBonNumber.trim() }),
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setActionError(readErrorMessage(payload, "Le numéro de bon n’a pas pu être modifié."));
        return;
      }
      setConfirmState(null);
      setDetailOrder(null);
      setBulkSummary(`N° de bon de la commande #${orderId} mis à jour.`);
      await refreshBothSections();
      router.refresh();
    } catch {
      setActionError("Une erreur inattendue est survenue.");
    } finally {
      setActionPending(false);
    }
  }

  async function runStatusTransition(orderId: number, action: "cancel" | "ship" | "prepare" | "ready" | "confirm") {
    setActionPending(true);
    setActionError("");
    try {
      const statusMap = {
        confirm: "CONFIRMED",
        prepare: "PREPARING",
        ready: "READY",
        ship: "SHIPPED",
        cancel: "CANCELLED",
      };
      const url = action === "confirm"
        ? `/api/v1/orders/${orderId}/confirm`
        : action === "cancel" || action === "ship"
        ? `/api/v1/orders/${orderId}/${action}`
        : `/api/v1/orders/${orderId}/status`;
      const body = action === "confirm"
        ? JSON.stringify({ bonNumber: confirmationBonNumber.trim() })
        : (action === "prepare" || action === "ready")
          ? JSON.stringify({ status: statusMap[action] })
          : undefined;

      const response = await fetch(url, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body,
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const fallback =
          action === "cancel" ? "La commande n'a pas pu être annulée." :
            action === "ship" ? "La commande n'a pas pu être expédiée." :
              action === "prepare" ? "La commande n'a pas pu passer en préparation." :
                "La commande n'a pas pu être marquée prête.";
        setActionError(readErrorMessage(payload, fallback));
        // On 409, reload authoritative state
        if (response.status === 409) {
          await refreshBothSections();
        }
        return;
      }

      setConfirmState(null);
      setDetailOrder(null);
      setBulkSummary(
        action === "confirm" ? `Commande #${orderId} confirmée.` :
          action === "cancel" ? `Commande #${orderId} annulée.` :
          action === "ship" ? `Commande #${orderId} expédiée.` :
            action === "prepare" ? `Commande #${orderId} en préparation.` :
              `Commande #${orderId} prête.`
      );
      await refreshBothSections();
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
      await refreshBothSections();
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

  function askConfirm(state: ConfirmState) {
    setDetailOrder(null);
    setActionError("");
    if (state.kind === "confirm" || state.kind === "edit-bon") setConfirmationBonNumber(state.order.bonNumber ?? "");
    else setConfirmationBonNumber("");
    setConfirmState(state);
  }

  function confirmAction() {
    if (!confirmState) return;
    if ((confirmState.kind === "confirm" || confirmState.kind === "edit-bon") && !confirmationBonNumber.trim()) {
      setActionError("Le numéro de bon est requis.");
      return;
    }
    if (confirmState.kind === "edit-bon") {
      void runBonNumberEdit(confirmState.order.id);
      return;
    }
    if (confirmState.kind === "ship-ready") {
      void runBulkShip();
      return;
    }
    void runStatusTransition(confirmState.order.id, confirmState.kind);
  }

  const visibleOrders = orders;
  const hasFilters = Object.values(filters).some((value) => value !== "");

  const confirmTitle =
    confirmState?.kind === "edit-bon" ? `Modifier le numéro de bon #${confirmState.order.id}` :
      confirmState?.kind === "confirm" ? `Confirmer la commande #${confirmState.order.id} ?` :
      confirmState?.kind === "cancel" ? `Annuler la commande #${confirmState.order.id} ?` :
      confirmState?.kind === "ship" ? `Expédier la commande #${confirmState.order.id} ?` :
        confirmState?.kind === "prepare" ? `Prendre en préparation la commande #${confirmState.order.id} ?` :
          confirmState?.kind === "ready" ? `Marquer prête la commande #${confirmState.order.id} ?` :
            "Expédier toutes les commandes prêtes ?";

  const confirmMessage =
    confirmState?.kind === "edit-bon" ? "Saisissez le nouveau numéro de bon." :
      confirmState?.kind === "confirm" ? "Renseignez le numéro de bon pour confirmer cette commande." :
      confirmState?.kind === "cancel" ? "La commande passera au statut « Annulée ». Cette action est définitive." :
      confirmState?.kind === "ship" ? "La commande sera marquée comme remise au transporteur." :
        confirmState?.kind === "prepare" ? "La commande passera au statut « En préparation »." :
          confirmState?.kind === "ready" ? "La commande passera au statut « Prête »." :
            "Toutes les commandes au statut « Prête » seront marquées comme expédiées.";

  const confirmLabel =
    confirmState?.kind === "edit-bon" ? "Modifier" :
      confirmState?.kind === "confirm" ? "Confirmer" :
      confirmState?.kind === "cancel" ? "Confirmer l'annulation" :
      confirmState?.kind === "ship" ? "Confirmer l'expédition" :
        confirmState?.kind === "prepare" ? "Mettre en préparation" :
          confirmState?.kind === "ready" ? "Marquer prête" :
            "Expédier les commandes prêtes";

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
            {refreshMessage ? <p className="muted" role="status" style={{ margin: ".35rem 0 0", fontSize: ".82rem" }}>{refreshMessage}</p> : null}
          </div>
          <div style={{ display: "flex", gap: ".6rem", flexWrap: "wrap" }}>
            {canCreateOrder ? (
              <button
                type="button"
                onClick={() => setShowCreateForm(true)}
                style={{ padding: ".55rem .85rem", fontSize: ".88rem" }}
              >
                + Nouvelle commande
              </button>
            ) : null}
            {canBulkShip ? (
              <button
                type="button"
                onClick={() => askConfirm({ kind: "ship-ready" })}
                disabled={actionPending || loading}
                style={{ padding: ".55rem .85rem", fontSize: ".88rem" }}
              >
                Expédier toutes les commandes prêtes
              </button>
            ) : null}
            {canExport ? (
              <button
                type="button"
                className="button-secondary"
                onClick={handleExport}
                disabled={exporting || loading}
                style={{ padding: ".55rem .85rem", fontSize: ".88rem" }}
              >
                {exporting ? "Préparation de l'export…" : "Exporter (XLS)"}
              </button>
            ) : null}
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
              onChange={(event) => updateFilter("status", event.target.value as OrderFilters["status"])}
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
            Responsable
            <select
              value={filters.commercialId}
              onChange={(event) => updateFilter("commercialId", event.target.value)}
              style={selectStyle}
              aria-label="Filtrer par responsable"
            >
              <option value="">Tous les responsables</option>
              {ownerOptions.map((owner) => (
                <option key={owner.id} value={owner.id}>
                  {owner.name}
                  {owner.role === "SUPERADMIN" ? " (Superadmin)" : ""}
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
                  <th>Responsable</th>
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
                  <>
                    {todayOrders.length > 0 ? (
                      <tr>
                        <td colSpan={9} style={{ background: "#f8fafc", padding: ".8rem 1rem" }}>
                          <strong style={{
                            fontWeight:"bolder",
                            fontSize: "1.05rem",
                          }}>Commandes d’aujourd’hui</strong>
                          <span className="badge badge-info" style={{ marginLeft: ".5rem" }}>{todayOrders.length}</span>
                        </td>
                      </tr>
                    ) : null}
                    {todayOrders.map((order) => {
                    const meta = STATUS_META[order.status];
                    return (
                      <tr key={order.id}>
                        <td>
                          <strong>#{order.id}</strong>
                          {order.bonNumber ? <div className="muted" style={{ fontSize: ".78rem" }}>Bon : {order.bonNumber}</div> : null}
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
                            {order.status === "PENDING" && (userRole === "SUPERADMIN" || userRole === "ORDER_MANAGER") ? (
                              <button
                                type="button"
                                style={smallButtonStyle}
                                onClick={() => askConfirm({ kind: "confirm", order })}
                              >
                                Confirmer
                              </button>
                            ) : null}
                            {order.status === "CONFIRMED" ? (
                              <button
                                type="button"
                                style={smallButtonStyle}
                                onClick={() => askConfirm({ kind: "prepare", order })}
                              >
                                Préparer
                              </button>
                            ) : null}
                            {order.status === "PREPARING" ? (
                              <button
                                type="button"
                                style={{ ...smallButtonStyle, background: "#087443", color: "#fff" }}
                                onClick={() => askConfirm({ kind: "ready", order })}
                              >
                                Prête
                              </button>
                            ) : null}
                            {order.status === "READY" ? (
                              <button
                                type="button"
                                style={smallButtonStyle}
                                onClick={() => askConfirm({ kind: "ship", order })}
                              >
                                Expédier
                              </button>
                            ) : null}
                            {CANCELLABLE_STATUSES.includes(order.status) ? (
                              <button
                                type="button"
                                className="button-secondary"
                                style={smallButtonStyle}
                                onClick={() => askConfirm({ kind: "cancel", order })}
                              >
                                Annuler
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                    })}
                    {earlierOrders.length > 0 ? (
                      <tr>
                        <td colSpan={9} style={{ background: "#f8fafc", padding: ".8rem 1rem" }}>
                          <strong>Commandes antérieures</strong>
                          <span className="badge badge-muted" style={{ marginLeft: ".5rem" }}>{earlierOrders.length}</span>
                        </td>
                      </tr>
                    ) : null}
                    {earlierOrders.map((order) => {
                    const meta = STATUS_META[order.status];
                    return (
                      <tr key={order.id}>
                        <td><strong>#{order.id}</strong>{order.bonNumber ? <div className="muted" style={{ fontSize: ".78rem" }}>Bon : {order.bonNumber}</div> : null}</td>
                        <td style={{ whiteSpace: "nowrap" }}>{formatDateTime(order.createdAt)}</td>
                        <td><div style={{ fontWeight: 700 }}>{order.customerName}</div><div className="muted" style={{ fontSize: ".82rem" }}>{order.customerPhone}</div></td>
                        <td>{order.wilaya}<div className="muted" style={{ fontSize: ".82rem" }}>{order.commune}</div></td>
                        <td>{order.commercial?.name ?? "—"}</td>
                        <td>{order.preparedBy?.name ?? "—"}</td>
                        <td style={{ whiteSpace: "nowrap" }}>{formatMoney(order.totalAmount)}</td>
                        <td><span className="badge" style={{ background: meta.background, color: meta.color, border: `1px solid ${meta.border}`, whiteSpace: "nowrap" }}>{meta.label}</span></td>
                        <td>
                          <div style={{ display: "flex", gap: ".4rem", flexWrap: "wrap" }}>
                            <button type="button" className="button-secondary" style={smallButtonStyle} onClick={() => { setActionError(""); setDetailOrder(order); }}>Détail</button>
                            {order.status === "PENDING" && (userRole === "SUPERADMIN" || userRole === "ORDER_MANAGER") ? <button type="button" style={smallButtonStyle} onClick={() => askConfirm({ kind: "confirm", order })}>Confirmer</button> : null}
                            {order.status === "CONFIRMED" ? <button type="button" style={smallButtonStyle} onClick={() => askConfirm({ kind: "prepare", order })}>Préparer</button> : null}
                            {order.status === "PREPARING" ? <button type="button" style={{ ...smallButtonStyle, background: "#087443", color: "#fff" }} onClick={() => askConfirm({ kind: "ready", order })}>Prête</button> : null}
                            {order.status === "READY" ? <button type="button" style={smallButtonStyle} onClick={() => askConfirm({ kind: "ship", order })}>Expédier</button> : null}
                            {CANCELLABLE_STATUSES.includes(order.status) ? <button type="button" className="button-secondary" style={smallButtonStyle} onClick={() => askConfirm({ kind: "cancel", order })}>Annuler</button> : null}
                          </div>
                        </td>
                      </tr>
                    );
                    })}
                  </>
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
              visibleOrders.map((order, index) => {
                const meta = STATUS_META[order.status];
                return (
                  <Fragment key={order.id}>
                    {index === 0 && todayOrders.length > 0 ? (
                      <h2 style={{ margin: "0 0 -.25rem" }}>Commandes d’aujourd’hui <span className="badge badge-info">{todayOrders.length}</span></h2>
                    ) : null}
                    {index === todayOrders.length && earlierOrders.length > 0 ? (
                      <h3 style={{ margin: "1rem 0 -.25rem" }}>Commandes antérieures <span className="badge badge-muted">{earlierOrders.length}</span></h3>
                    ) : null}
                  <article className="table-card">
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
                        <span className="table-card-label">Responsable</span>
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
                      {order.status === "PENDING" && (userRole === "SUPERADMIN" || userRole === "ORDER_MANAGER") ? (
                        <button
                          type="button"
                          className="table-card-btn"
                          onClick={() => askConfirm({ kind: "confirm", order })}
                        >
                          Confirmer
                        </button>
                      ) : null}
                      {order.status === "CONFIRMED" ? (
                        <button
                          type="button"
                          className="table-card-btn"
                          onClick={() => askConfirm({ kind: "prepare", order })}
                        >
                          Préparer
                        </button>
                      ) : null}
                      {order.status === "PREPARING" ? (
                        <button
                          type="button"
                          className="table-card-btn"
                          style={{ background: "#087443", color: "#fff" }}
                          onClick={() => askConfirm({ kind: "ready", order })}
                        >
                          Prête
                        </button>
                      ) : null}
                      {order.status === "READY" ? (
                        <button
                          type="button"
                          className="table-card-btn"
                          onClick={() => askConfirm({ kind: "ship", order })}
                        >
                          Expédier
                        </button>
                      ) : null}
                      {CANCELLABLE_STATUSES.includes(order.status) ? (
                        <button
                          type="button"
                          className="button-secondary table-card-btn"
                          onClick={() => askConfirm({ kind: "cancel", order })}
                        >
                          Annuler
                        </button>
                      ) : null}
                    </div>
                  </article>
                  </Fragment>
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
              onClick={() => void earlierQuery.fetchNextPage()}
              disabled={earlierQuery.isFetchingNextPage}
            >
              {earlierQuery.isFetchingNextPage ? "Chargement…" : "Charger plus"}
            </button>
          </div>
        ) : null}
      </section>

      {/* Detail Modal */}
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
                <p className="muted" style={labelStyle}>Responsable</p>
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
              <div>
                <p className="muted" style={labelStyle}>N° de bon</p>
                <p style={valueStyle}>{detailOrder.bonNumber ?? "—"}</p>
              </div>
            </div>

            <div className="responsive-table-container" style={{ marginTop: "1.3rem" }}>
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
                    {detailOrder.items.map((item,i) => (
                      <tr key={i}>
                        <td>
                          {item.productName}{" "}
                          <span className="muted" style={{ fontSize: ".8rem" }}>
                            #{item.productReference}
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
              <div className="table-cards-view" aria-label="Produits de la commande">
                {detailOrder.items.length > 0 ? (
                  detailOrder.items.map((item) => (
                    <article key={item.id} className="table-card">
                      <div className="table-card-header">
                        <div className="table-card-title-group">
                          <h3 className="table-card-title">{item.productName}</h3>
                          <span className="muted" style={{ fontSize: ".8rem" }}>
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
                          <span className="table-card-value">{formatMoney(item.unitPrice)}</span>
                        </div>
                        <div className="table-card-field">
                          <span className="table-card-label">Total ligne</span>
                          <span className="table-card-value table-card-price">
                            {formatMoney(String(Number(item.unitPrice) * item.quantity))}
                          </span>
                        </div>
                      </div>
                    </article>
                  ))
                ) : (
                  <p className="muted">Aucun produit dans cette commande.</p>
                )}
                <div className="table-card-grid" style={{ marginTop: ".25rem" }}>
                  {Number(detailOrder.reductionAmount) > 0 ? (
                    <>
                      <div className="table-card-field">
                        <span className="table-card-label">Sous-total</span>
                        <span className="table-card-value">{formatMoney(detailOrder.subtotalAmount)}</span>
                      </div>
                      <div className="table-card-field">
                        <span className="table-card-label">Réduction</span>
                        <span className="table-card-value">
                          −{formatMoney(detailOrder.reductionAmount)}
                          {detailOrder.reductionType === "PERCENTAGE" && detailOrder.reductionValue
                            ? ` (${Number(detailOrder.reductionValue)}%)`
                            : ""}
                        </span>
                      </div>
                    </>
                  ) : null}
                  <div className="table-card-field">
                    <span className="table-card-label">Total commande</span>
                    <span className="table-card-value table-card-price">
                      {formatMoney(detailOrder.totalAmount)}
                    </span>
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
              {detailOrder.status === "PENDING" && (userRole === "SUPERADMIN" || userRole === "ORDER_MANAGER") ? (
                <button type="button" onClick={() => askConfirm({ kind: "confirm", order: detailOrder })}>
                  Confirmer
                </button>
              ) : null}
              {detailOrder.status !== "CANCELLED" && (userRole === "SUPERADMIN" || userRole === "ORDER_MANAGER") ? (
                <button type="button" className="button-secondary" onClick={() => askConfirm({ kind: "edit-bon", order: detailOrder })}>
                  Modifier le N° de bon
                </button>
              ) : null}
              {detailOrder.status === "CONFIRMED" ? (
                <button type="button" onClick={() => askConfirm({ kind: "prepare", order: detailOrder })}>
                  Mettre en préparation
                </button>
              ) : null}
              {detailOrder.status === "PREPARING" ? (
                <button type="button" style={{ background: "#087443", color: "#fff" }} onClick={() => askConfirm({ kind: "ready", order: detailOrder })}>
                  Marquer prête
                </button>
              ) : null}
              {detailOrder.status === "READY" ? (
                <button type="button" onClick={() => askConfirm({ kind: "ship", order: detailOrder })}>
                  Expédier la commande
                </button>
              ) : null}
              {CANCELLABLE_STATUSES.includes(detailOrder.status) ? (
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => askConfirm({ kind: "cancel", order: detailOrder })}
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

      {/* Confirm Modal */}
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
            {confirmState.kind === "confirm" || confirmState.kind === "edit-bon" ? (
              <label>
                Numéro de bon
                <input
                  value={confirmationBonNumber}
                  onChange={(event) => setConfirmationBonNumber(event.target.value)}
                  maxLength={64}
                  disabled={actionPending}
                  placeholder="Ex: BON-2026-001"
                />
              </label>
            ) : null}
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

      {/* Manager Order-Creation Modal */}
      {showCreateForm ? (
        <ManagerOrderCreateDialog
          userId={userId}
          commercials={commercials}
          userRole={userRole}
          onSuccess={(createdOrderId) => {
            setShowCreateForm(false);
            setBulkSummary(`Commande #${createdOrderId} créée avec succès.`);
            void refreshBothSections();
            router.refresh();
          }}
          onClose={() => setShowCreateForm(false)}
        />
      ) : null}
    </div>
  );
}

const PHONE_PATTERN = /^[0-9+()\s-]{6,20}$/;

function ManagerOrderCreateDialog({
  userId,
  commercials,
  userRole,
  onSuccess,
  onClose,
}: {
  userId: number;
  commercials: SafeUser[];
  userRole: UserRole;
  onSuccess: (createdOrderId: number) => void;
  onClose: () => void;
}) {
  const modalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    modalRef.current?.focus();
  }, []);

  return (
    <div
      className="manager-order-overlay"
      role="presentation"
      onClick={onClose}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div
        ref={modalRef}
        className="manager-order-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="order-create-title"
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="manager-order-modal-header">
          <div>
            <h2 id="order-create-title" style={{ marginBottom: ".25rem" }}>
              Nouvelle commande
            </h2>
            <p className="muted" style={{ marginBottom: 0, fontSize: ".9rem" }}>
              {userRole === "SUPERADMIN"
                ? "Sélectionnez des produits dans le catalogue puis complétez les informations de commande (vous êtes responsable par défaut)."
                : "Sélectionnez des produits dans le catalogue puis attribuez un commercial responsable."}
            </p>
          </div>
          <button
            type="button"
            className="button-secondary button-small"
            onClick={onClose}
            aria-label="Fermer la fenêtre de création de commande"
          >
            Fermer
          </button>
        </div>

        <ManagerOrderCreateForm
          userId={userId}
          commercials={commercials}
          userRole={userRole}
          onSuccess={onSuccess}
          onCancel={onClose}
        />
      </div>
    </div>
  );
}

async function fetchAvailableProducts(): Promise<SafeProduct[]> {
  const response = await fetch("/api/v1/products?available=true&limit=100", {
    cache: "no-store",
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(payload?.data)) {
    throw new Error(
      readErrorMessage(payload, "Impossible de charger le catalogue produits.")
    );
  }
  return (payload.data as SafeProduct[]).filter((product) => product.isAvailable);
}

function ManagerOrderCreateForm({
  userId,
  commercials,
  userRole,
  onSuccess,
  onCancel,
}: {
  userId: number;
  commercials: SafeUser[];
  userRole: UserRole;
  onSuccess: (createdOrderId: number) => void;
  onCancel: () => void;
}) {
  const formId = useId();
  const isSuperadmin = userRole === "SUPERADMIN";
  const requiresCommercial = !isSuperadmin && userRole !== "COMMERCIAL";

  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [cartSnapshots, setCartSnapshots] = useState<Record<number, SafeProduct>>({});
  const [cart, setCart] = useState<CartLine[]>([]);
  const [commercialId, setCommercialId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [wilaya, setWilaya] = useState("");
  const [commune, setCommune] = useState("");
  const [bonNumber, setBonNumber] = useState("");
  const [reductionInput, setReductionInput] = useState("0");

  const communesOptions = useMemo(
    () => getCommunesForWilaya(wilaya),
    [wilaya]
  );
  const productsQuery = useQuery({
    queryKey: productKeys.list(userId, userRole, { available: "true", limit: 100 }),
    queryFn: fetchAvailableProducts,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });

  const products = useMemo(() => productsQuery.data ?? [], [productsQuery.data]);
  const productsLoading = productsQuery.isPending || productsQuery.isFetching;
  const productsError =
    productsQuery.error instanceof Error ? productsQuery.error.message : "";

  const productsById = useMemo(() => {
    const map = new Map<number, SafeProduct>();
    for (const cached of Object.values(cartSnapshots)) {
      map.set(cached.id, { ...cached, isAvailable: false });
    }
    for (const product of products) {
      map.set(product.id, product);
    }
    return map;
  }, [cartSnapshots, products]);

  const previewSubtotal = useMemo(
    () => calculatePreviewSubtotal(cart, productsById),
    [cart, productsById]
  );

  const normalizedReductionInput = normalizeReductionAmountInput(reductionInput);

  const reductionPreview = useMemo(
    () => computeOrderReduction(previewSubtotal, "FIXED", normalizedReductionInput),
    [previewSubtotal, normalizedReductionInput]
  );

  const reductionInputError = getReductionFieldError(
    "FIXED",
    reductionInput,
    previewSubtotal
  );

  function handleAddProduct(productId: number) {
    const product = productsById.get(productId);
    if (!product || product.stockQuantity <= 0) return;
    const existing = cart.find((line) => line.productId === productId);
    if (existing && existing.quantity >= product.stockQuantity) return;
    setCartSnapshots((prev) => ({ ...prev, [productId]: product }));
    setCart((prev) => addToCart(prev, productId, 1));
    setError("");
  }

  function handleIncrement(productId: number) {
    const maximum = productsById.get(productId)?.stockQuantity ?? 1;
    setCart((prev) => {
      const line = prev.find((item) => item.productId === productId);
      return line && line.quantity >= maximum ? prev : incrementCartLine(prev, productId);
    });
    setError("");
  }

  function handleDecrement(productId: number) {
    setCart((prev) => decrementCartLine(prev, productId));
    setError("");
  }

  function handleSetQuantity(productId: number, quantity: number) {
    const maximum = productsById.get(productId)?.stockQuantity ?? 1;
    setCart((prev) => setCartLineQuantity(prev, productId, Math.min(quantity, maximum)));
    setError("");
  }

  function handleRemove(productId: number) {
    setCart((prev) => removeFromCart(prev, productId));
    setError("");
  }

  function resetState() {
    setCart([]);
    setCartSnapshots({});
    setCommercialId("");
    setCustomerName("");
    setCustomerPhone("");
    setWilaya("");
    setCommune("");
    setBonNumber("");
    setReductionInput("0");
    setError("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (requiresCommercial && !commercialId) {
      setError("Veuillez sélectionner un commercial responsable.");
      return;
    }
    if (cart.length === 0) {
      setError("Ajoutez au moins un produit au panier.");
      return;
    }
    if (customerName.trim().length < 2) {
      setError("Le nom du client doit comporter au moins 2 caractères.");
      return;
    }
    if (!PHONE_PATTERN.test(customerPhone.trim())) {
      setError("Le numéro de téléphone est invalide.");
      return;
    }
    if (wilaya.trim().length < 2) {
      setError("La wilaya est requise.");
      return;
    }
    if (commune.trim().length < 2) {
      setError("La commune est requise.");
      return;
    }
    if (reductionInputError) {
      setError("");
      return;
    }

    setPending(true);
    setError("");

    const reductionValue = Number(normalizedReductionInput.trim());

    const body: {
      items: CartLine[];
      customerName: string;
      customerPhone: string;
      wilaya: string;
      commune: string;
      commercialId?: number;
      bonNumber?: string;
      reductionType: "FIXED";
      reductionValue: number;
    } = {
      items: cart.map((line) => ({
        productId: line.productId,
        quantity: line.quantity,
      })),
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      wilaya: wilaya.trim(),
      commune: commune.trim(),
      reductionType: "FIXED",
      reductionValue,
    };

    if (commercialId) {
      body.commercialId = Number(commercialId);
    }
    if ((userRole === "SUPERADMIN" || userRole === "ORDER_MANAGER") && bonNumber.trim()) {
      body.bonNumber = bonNumber.trim();
    }

    try {
      const response = await fetch("/api/v1/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        setError(readCreateOrderError(response.status, payload, productsById));
        if (response.status === 409) {
          void productsQuery.refetch();
        }
        return;
      }

      const record = asRecord(payload);
      const data = asRecord(record?.data);
      const createdId = typeof data?.id === "number" ? data.id : 0;

      resetState();
      onSuccess(createdId);
    } catch {
      setError("Une erreur inattendue est survenue lors de la création de la commande.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="manager-order-layout">
      <OrderCatalogue
        products={products}
        cart={cart}
        onAdd={handleAddProduct}
        loading={productsLoading}
        error={productsError}
        onRetry={() => void productsQuery.refetch()}
        disabled={pending}
      />

      <OrderCart
        cart={cart}
        productsById={productsById}
        onIncrement={handleIncrement}
        onDecrement={handleDecrement}
        onSetQuantity={handleSetQuantity}
        onRemove={handleRemove}
        disabled={pending}
      >
        <form
          className="stack"
          style={{ gap: ".75rem", marginTop: ".35rem" }}
          onSubmit={handleSubmit}
          noValidate
        >
          <label htmlFor={`${formId}-owner`}>
            {isSuperadmin ? "Responsable de la commande" : "Commercial responsable"}
            <select
              id={`${formId}-owner`}
              value={commercialId}
              onChange={(event) => setCommercialId(event.target.value)}
              required={requiresCommercial}
              disabled={pending}
              style={selectStyle}
            >
              <option value="">
                {isSuperadmin
                  ? "Moi-même (Superadmin)"
                  : "— Sélectionner un commercial —"}
              </option>
              {commercials.map((commercial) => (
                <option key={commercial.id} value={commercial.id}>
                  {commercial.name} (@{commercial.username})
                </option>
              ))}
            </select>
          </label>

          <label htmlFor={`${formId}-name`}>
            Nom du client
            <input
              id={`${formId}-name`}
              name="customerName"
              autoComplete="name"
              value={customerName}
              onChange={(event) => setCustomerName(event.target.value)}
              required
              minLength={2}
              maxLength={150}
              disabled={pending}
              placeholder="ex: Amina Benali"
            />
          </label>

          <label htmlFor={`${formId}-phone`}>
            Téléphone
            <input
              id={`${formId}-phone`}
              name="customerPhone"
              type="tel"
              autoComplete="tel"
              value={customerPhone}
              onChange={(event) => setCustomerPhone(event.target.value)}
              required
              pattern="[0-9+()\s-]{6,20}"
              disabled={pending}
              placeholder="ex: 0550 12 34 56"
            />
          </label>
          {(userRole === "SUPERADMIN" || userRole === "ORDER_MANAGER") ? (
            <label htmlFor={`${formId}-bon`}>
              Numéro de bon <span className="muted">(facultatif)</span>
              <input
                id={`${formId}-bon`}
                name="bonNumber"
                value={bonNumber}
                onChange={(event) => setBonNumber(event.target.value)}
                maxLength={64}
                disabled={pending}
                placeholder="Ex: BON-2026-001"
              />
            </label>
          ) : null}
          <label htmlFor={`${formId}-wilaya`}>
            Wilaya
            <select
              id={`${formId}-wilaya`}
              name="wilaya"
              required
              value={wilaya}
              disabled={pending}
              onChange={(e) => {
                setWilaya(e.target.value);
                setCommune("");
              }}
              aria-label="Sélectionner une wilaya"
            >
              <option value="">Sélectionnez une wilaya…</option>
              {ALGERIA_WILAYAS.map((w) => (
                <option key={w.code} value={w.name}>
                  {w.label}
                </option>
              ))}
            </select>
          </label>

          <label htmlFor={`${formId}-commune`}>
            Commune
            <select
              id={`${formId}-commune`}
              name="commune"
              required
              value={commune}
              onChange={(e) => setCommune(e.target.value)}
              disabled={pending || !wilaya}
              aria-label="Sélectionner une commune"
            >
              <option value="">
                {wilaya
                  ? "Sélectionnez une commune…"
                  : "Sélectionnez d'abord une wilaya"}
              </option>
              {communesOptions.map((communeName) => (
                <option key={communeName} value={communeName}>
                  {communeName}
                </option>
              ))}
            </select>
          </label>

          <div
            style={{
              border: "1px solid var(--border)",
              borderRadius: "10px",
              padding: "0.75rem 0.9rem",
            }}
          >
            <label htmlFor={`${formId}-reduction`} style={{ marginBottom: 0 }}>
              Réduction commerciale DA
              <input
                id={`${formId}-reduction`}
                name="reductionValue"
                type="number"
                min={0}
                step="1"
                max={previewSubtotal}
                inputMode="decimal"
                value={reductionInput}
                onChange={(event) => {
                  setReductionInput(event.target.value);
                  setError("");
                }}
                disabled={pending}
                placeholder="ex: 500"
              />
            </label>
            {reductionInputError ? (
              <span
                className="form-error"
                role="alert"
                style={{ display: "block", marginTop: "0.35rem" }}
              >
                {reductionInputError}
              </span>
            ) : null}
          </div>

          <div style={{ display: "grid", gap: "0.35rem", fontSize: "0.9rem" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: "0.75rem",
              }}
            >
              <span className="muted">Sous-total</span>
              <span>{formatOrderAmount(reductionPreview.subtotal)}</span>
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: "0.75rem",
              }}
            >
              <span className="muted">
                {formatReductionLabel(
                  "FIXED",
                  reductionInput.trim() === ""
                    ? null
                    : Number(normalizedReductionInput)
                )}
              </span>
              <span>
                {reductionPreview.reductionAmount > 0
                  ? `− ${formatOrderAmount(reductionPreview.reductionAmount)}`
                  : formatOrderAmount(0)}
              </span>
            </div>
          </div>

          <div className="cart-total" style={{ fontSize: "1rem", marginTop: 0 }}>
            <span>Total à payer</span>
            <span>{formatOrderAmount(reductionPreview.total)}</span>
          </div>

          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}

          <div style={{ display: "flex", gap: ".6rem", marginTop: ".35rem", flexWrap: "wrap" }}>
            <button type="submit" disabled={pending} style={{ flex: 1 }}>
              {pending ? "Création…" : "Créer la commande"}
            </button>
            <button
              type="button"
              className="button-secondary"
              disabled={pending}
              onClick={onCancel}
            >
              Annuler
            </button>
          </div>
        </form>
      </OrderCart>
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
