"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ManagerOrderCreateDialog } from "@/app/admin/components/manager-order-create-dialog";
import type { SafeUser, UserRole } from "@/lib/auth/types";
import {
  formatOrderAmount,
} from "@/lib/orders/cart";
import type { SafeOrder, SafeOrderExchange } from "@/lib/orders/types";
import { buildOrderListQueryFn } from "@/lib/query/orders";
import { orderKeys } from "@/lib/query/keys";
import { STATUS_META, STATUS_ORDER, CANCELLABLE_STATUSES } from "@/lib/orders/status-meta";
import { getAlgiersDayBoundary } from "@/lib/orders/date";

type OrderView = Omit<SafeOrder, "createdAt" | "updatedAt" | "exchanges"> & {
  createdAt: string;
  updatedAt: string;
  exchanges?: Array<Omit<SafeOrderExchange, "createdAt"> & { createdAt: string | Date }>;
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
  | { kind: "edit-notes"; order: OrderView }
  | { kind: "ship"; order: OrderView }
  | { kind: "prepare"; order: OrderView }
  | { kind: "ready"; order: OrderView }
  | { kind: "ship-ready" };

// --- Exchange form types ---

type ReturnLineForm = {
  productId: number;
  productName: string;
  currentQuantity: number;
  returnedQuantity: number;
  sellableQuantity: number;
};

type ReplacementLineForm = {
  productId: string; // string while typing
  quantity: number;
};

type ExchangeFormState = {
  order: OrderView;
  returnLines: ReturnLineForm[];
  replacementLines: ReplacementLineForm[];
};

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
  const [confirmationNotes, setConfirmationNotes] = useState("");
  const [bulkSummary, setBulkSummary] = useState("");
  const [exporting, setExporting] = useState(false);

  // Exchange modal state
  const [exchangeForm, setExchangeForm] = useState<ExchangeFormState | null>(null);
  const [exchangePending, setExchangePending] = useState(false);
  const [exchangeError, setExchangeError] = useState("");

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

  async function runNotesEdit(orderId: number) {
    setActionPending(true);
    setActionError("");
    try {
      const response = await fetch(`/api/v1/orders/${orderId}/notes`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes: confirmationNotes }),
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setActionError(readErrorMessage(payload, "Les remarques n’ont pas pu être modifiées."));
        return;
      }
      setConfirmState(null);
      setDetailOrder(null);
      setBulkSummary(`Remarques de la commande #${orderId} mises à jour.`);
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
        ? JSON.stringify({ notes: confirmationNotes })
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
                action === "ready" ? "La commande n'a pas pu être marquée prête." :
                  "La commande n'a pas pu être confirmée.";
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

  function openExchangeForm(order: OrderView) {
    setDetailOrder(null);
    setExchangeError("");
    setExchangeForm({
      order,
      returnLines: order.items.map((item) => ({
        productId: item.productId,
        productName: item.productName,
        currentQuantity: item.quantity,
        returnedQuantity: 0,
        sellableQuantity: 0,
      })),
      replacementLines: [],
    });
  }

  async function runExchange() {
    if (!exchangeForm) return;
    setExchangePending(true);
    setExchangeError("");
    try {
      const returnedItems = exchangeForm.returnLines
        .filter((line) => line.returnedQuantity > 0)
        .map((line) => ({
          productId: line.productId,
          quantity: line.returnedQuantity,
          sellableQuantity: line.sellableQuantity,
        }));
      const replacementItems = exchangeForm.replacementLines
        .filter((line) => line.productId !== "" && line.quantity > 0)
        .map((line) => ({
          productId: Number(line.productId),
          quantity: line.quantity,
        }));

      const response = await fetch(`/api/v1/orders/${exchangeForm.order.id}/exchange`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ returnedItems, replacementItems }),
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const rec = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
        const err = rec.error && typeof rec.error === "object" ? rec.error as Record<string, unknown> : {};
        const message = typeof err.message === "string" && err.message.trim()
          ? err.message
          : "L'échange n'a pas pu être enregistré.";
        setExchangeError(message);
        if (response.status === 409) await refreshBothSections();
        return;
      }
      const orderId = exchangeForm.order.id;
      setExchangeForm(null);
      setBulkSummary(`Commande #${orderId} échangée et repassée en attente.`);
      await refreshBothSections();
      router.refresh();
    } catch {
      setExchangeError("Une erreur inattendue est survenue.");
    } finally {
      setExchangePending(false);
    }
  }

  function askConfirm(state: ConfirmState) {
    setDetailOrder(null);
    setActionError("");
    if (state.kind === "confirm" || state.kind === "edit-notes") setConfirmationNotes(state.order.notes ?? "");
    else setConfirmationNotes("");
    setConfirmState(state);
  }

  function confirmAction() {
    if (!confirmState) return;
    if (confirmState.kind === "edit-notes") {
      void runNotesEdit(confirmState.order.id);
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
    confirmState?.kind === "edit-notes" ? `Modifier les remarques de la commande #${confirmState.order.id}` :
      confirmState?.kind === "confirm" ? `Confirmer la commande #${confirmState.order.id} ?` :
      confirmState?.kind === "cancel" ? `Annuler la commande #${confirmState.order.id} ?` :
      confirmState?.kind === "ship" ? `Expédier la commande #${confirmState.order.id} ?` :
        confirmState?.kind === "prepare" ? `Prendre en préparation la commande #${confirmState.order.id} ?` :
          confirmState?.kind === "ready" ? `Marquer prête la commande #${confirmState.order.id} ?` :
            "Expédier toutes les commandes prêtes ?";

  const confirmMessage =
    confirmState?.kind === "edit-notes" ? "Saisissez ou modifiez les remarques de la commande." :
      confirmState?.kind === "confirm" ? "Vous pouvez ajouter des remarques, mais elles ne sont pas obligatoires." :
      confirmState?.kind === "cancel" ? "La commande passera au statut « Annulée ». Cette action est définitive." :
      confirmState?.kind === "ship" ? "La commande sera marquée comme remise au transporteur." :
        confirmState?.kind === "prepare" ? "La commande passera au statut « En préparation »." :
          confirmState?.kind === "ready" ? "La commande passera au statut « Prête »." :
            "Toutes les commandes au statut « Prête » seront marquées comme expédiées.";

  const confirmLabel =
    confirmState?.kind === "edit-notes" ? "Enregistrer" :
      confirmState?.kind === "confirm" ? "Confirmer" :
      confirmState?.kind === "cancel" ? "Confirmer l'annulation" :
      confirmState?.kind === "ship" ? "Confirmer l'expédition" :
        confirmState?.kind === "prepare" ? "Mettre en préparation" :
          confirmState?.kind === "ready" ? "Marquer prête" :
            "Expédier les commandes prêtes";

  function renderOrderRow(order: OrderView) {
    const meta = STATUS_META[order.status];
    return (
      <tr key={order.id}>
        <td>
          <strong>#{order.id}</strong>
          {order.notes ? (
            <div className="muted" style={{ fontSize: ".78rem", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
              Notes : {order.notes}
            </div>
          ) : null}
        </td>
        <td style={{ whiteSpace: "nowrap" }}>{formatDateTime(order.createdAt)}</td>
        <td>
          <div style={{ fontWeight: 700 }}>{order.customerName}</div>
          <div className="muted" style={{ fontSize: ".82rem" }}>{order.customerPhone}</div>
        </td>
        <td>
          {order.wilaya}
          <div className="muted" style={{ fontSize: ".82rem" }}>{order.commune}</div>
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
              <button type="button" style={smallButtonStyle} onClick={() => askConfirm({ kind: "confirm", order })}>
                Confirmer
              </button>
            ) : null}
            {order.status === "CONFIRMED" ? (
              <button type="button" style={smallButtonStyle} onClick={() => askConfirm({ kind: "prepare", order })}>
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
              <button type="button" style={smallButtonStyle} onClick={() => askConfirm({ kind: "ship", order })}>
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
            {(order.status === "SHIPPED" || order.status === "DELIVERED") &&
              (userRole === "SUPERADMIN" || userRole === "ORDER_MANAGER") ? (
              <button
                type="button"
                style={{ ...smallButtonStyle, background: "#4034a8", color: "#fff" }}
                onClick={() => openExchangeForm(order)}
              >
                Échanger
              </button>
            ) : null}
          </div>
        </td>
      </tr>
    );
  }

  function renderOrderCard(order: OrderView) {
    const meta = STATUS_META[order.status];
    return (
      <article key={order.id} className="table-card">
        <div className="table-card-header">
          <div className="table-card-title-group">
            <span className="table-card-id">#{order.id}</span>
            <h3 className="table-card-title">{order.customerName}</h3>
            <span className="muted" style={{ fontSize: ".82rem" }}>{order.customerPhone}</span>
          </div>
          <span
            className="badge"
            style={{ background: meta.background, color: meta.color, border: `1px solid ${meta.border}` }}
          >
            {meta.label}
          </span>
        </div>
        <div className="table-card-grid">
          {order.notes ? (
            <div className="table-card-field" style={{ gridColumn: "1 / -1" }}>
              <span className="table-card-label">Notes / remarques</span>
              <span className="table-card-value" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                {order.notes}
              </span>
            </div>
          ) : null}
          <div className="table-card-field">
            <span className="table-card-label">Montant total</span>
            <span className="table-card-value table-card-price">{formatMoney(order.totalAmount)}</span>
          </div>
          <div className="table-card-field">
            <span className="table-card-label">Date</span>
            <span className="table-card-value">{formatDateTime(order.createdAt)}</span>
          </div>
          <div className="table-card-field">
            <span className="table-card-label">Livraison</span>
            <span className="table-card-value">{order.wilaya} · {order.commune}</span>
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
            <button type="button" className="table-card-btn" onClick={() => askConfirm({ kind: "confirm", order })}>
              Confirmer
            </button>
          ) : null}
          {order.status === "CONFIRMED" ? (
            <button type="button" className="table-card-btn" onClick={() => askConfirm({ kind: "prepare", order })}>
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
            <button type="button" className="table-card-btn" onClick={() => askConfirm({ kind: "ship", order })}>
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
          {(order.status === "SHIPPED" || order.status === "DELIVERED") &&
            (userRole === "SUPERADMIN" || userRole === "ORDER_MANAGER") ? (
            <button
              type="button"
              className="table-card-btn"
              style={{ background: "#4034a8", color: "#fff" }}
              onClick={() => openExchangeForm(order)}
            >
              Échanger
            </button>
          ) : null}
        </div>
      </article>
    );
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
            Client, téléphone ou remarque
            <input
              type="search"
              value={filters.search}
              onChange={(event) => updateFilter("search", event.target.value)}
              placeholder="ex: Ahmed, 0550… ou livraison urgente"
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

      <div className="stack" style={{ gap: "1rem" }}>
        {[
          { title: "Commandes d’aujourd’hui", orders: todayOrders, isToday: true, isPending: todayQuery.isPending },
          { title: "Commandes antérieures", orders: earlierOrders, isToday: false, isPending: earlierQuery.isPending },
        ].map((section) => (
          <section className="card" key={section.title}>
            <h2 style={{ marginBottom: "1rem" }}>
              {section.title}{" "}
              <span
               className={section.isToday ? "badge badge-info" : "badge badge-muted"}>
                {section.orders.length}
              </span>
            </h2>
            {section.orders.length === 0 ? (
              <p className="muted" role={section.isPending ? "status" : undefined} style={{ margin: 0, padding: "1rem 0" }}>
                {section.isPending
                  ? "Chargement des commandes…"
                  : section.isToday
                    ? "Aucune commande aujourd’hui."
                    : "Aucune commande antérieure."}
              </p>
            ) : (
              <div className="responsive-table-container">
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
                    <tbody>{section.orders.map(renderOrderRow)}</tbody>
                  </table>
                </div>
                <div className="table-cards-view">{section.orders.map(renderOrderCard)}</div>
              </div>
            )}
            {!section.isToday && nextCursor ? (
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
        ))}
      </div>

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
                <p className="muted" style={labelStyle}>Notes / remarques</p>
                <p style={{ ...valueStyle, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                  {detailOrder.notes || "Aucune remarque."}
                </p>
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

            {/* Exchange history */}
            {detailOrder.exchanges && detailOrder.exchanges.length > 0 ? (
              <section style={{ marginTop: "1.5rem" }}>
                <h3 style={{ marginBottom: ".75rem", fontSize: "1rem" }}>Historique des échanges</h3>
                {detailOrder.exchanges.map((exchange: SafeOrderExchange) => (
                  <div
                    key={exchange.id}
                    style={{
                      border: "1px solid var(--border)",
                      borderRadius: "10px",
                      padding: "1rem",
                      marginBottom: ".75rem",
                      background: "#f9fafb",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: ".5rem", marginBottom: ".6rem" }}>
                      <span style={{ fontWeight: 700, fontSize: ".9rem" }}>
                        {STATUS_META[exchange.previousStatus].label} → {STATUS_META[exchange.nextStatus].label}
                      </span>
                      <span className="muted" style={{ fontSize: ".82rem" }}>
                        {formatDateTime(exchange.createdAt instanceof Date ? exchange.createdAt.toISOString() : String(exchange.createdAt))}
                        {exchange.actor ? ` — ${exchange.actor.name}` : ""}
                      </span>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: ".5rem .9rem", fontSize: ".85rem" }}>
                      <div><span className="muted">Ancien total :</span> <strong>{formatMoney(exchange.previousTotalAmount)}</strong></div>
                      <div><span className="muted">Nouveau total :</span> <strong>{formatMoney(exchange.newTotalAmount)}</strong></div>
                    </div>
                    {exchange.returnedItems.length > 0 ? (
                      <div style={{ marginTop: ".5rem", fontSize: ".85rem" }}>
                        <span className="muted">Retournés : </span>
                        {exchange.returnedItems.map((item, i) => (
                          <span key={i}>
                            {item.productName} ×{item.returnedQuantity}
                            {item.sellableQuantity > 0 ? ` (${item.sellableQuantity} vendable${item.sellableQuantity > 1 ? "s" : ""})` : " (non vendable)"}
                            {i < exchange.returnedItems.length - 1 ? ", " : ""}
                          </span>
                        ))}
                      </div>
                    ) : null}
                    {exchange.replacementItems.length > 0 ? (
                      <div style={{ marginTop: ".35rem", fontSize: ".85rem" }}>
                        <span className="muted">Remplacements : </span>
                        {exchange.replacementItems.map((item, i) => (
                          <span key={i}>
                            {item.productName} ×{item.quantity}
                            {i < exchange.replacementItems.length - 1 ? ", " : ""}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </section>
            ) : null}

            <div style={{ display: "flex", gap: ".6rem", flexWrap: "wrap", marginTop: "1.3rem" }}>
              {detailOrder.status === "PENDING" && (userRole === "SUPERADMIN" || userRole === "ORDER_MANAGER") ? (
                <button type="button" onClick={() => askConfirm({ kind: "confirm", order: detailOrder })}>
                  Confirmer
                </button>
              ) : null}
              {detailOrder.status !== "CANCELLED" && (userRole === "SUPERADMIN" || userRole === "ORDER_MANAGER") ? (
                <button type="button" className="button-secondary" onClick={() => askConfirm({ kind: "edit-notes", order: detailOrder })}>
                  Modifier les remarques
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
              {(detailOrder.status === "SHIPPED" || detailOrder.status === "DELIVERED") &&
                (userRole === "SUPERADMIN" || userRole === "ORDER_MANAGER") ? (
                <button
                  type="button"
                  style={{ background: "#4034a8", color: "#fff" }}
                  onClick={() => openExchangeForm(detailOrder)}
                >
                  Échanger la commande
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
            {confirmState.kind === "confirm" || confirmState.kind === "edit-notes" ? (
              <label>
                Notes / remarques (facultatif)
                <textarea
                  value={confirmationNotes}
                  onChange={(event) => setConfirmationNotes(event.target.value)}
                  maxLength={5000}
                  rows={5}
                  disabled={actionPending}
                  placeholder="Ajouter un numéro de bon, des instructions ou toute autre remarque…"
                  style={{ ...inputStyle, minHeight: "8rem", resize: "vertical" }}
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

      {/* Exchange Modal */}
      {exchangeForm ? (
        <div style={overlayStyle} role="presentation">
          <div
            style={{ ...modalStyle, maxWidth: "680px" }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="exchange-modal-title"
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "1rem", marginBottom: "1.2rem" }}>
              <div>
                <h2 id="exchange-modal-title" style={{ marginBottom: ".2rem" }}>
                  Échanger — Commande #{exchangeForm.order.id}
                </h2>
                <p className="muted" style={{ margin: 0, fontSize: ".88rem" }}>
                  Statut actuel : {STATUS_META[exchangeForm.order.status].label}.
                  Après échange, la commande repassera en « En attente » et devra être reconfirmée.
                </p>
              </div>
            </div>

            {/* Returns section */}
            <section style={{ marginBottom: "1.5rem" }}>
              <h3 style={{ fontSize: ".92rem", marginBottom: ".75rem" }}>Articles retournés</h3>
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: ".87rem" }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: "left", padding: ".4rem .5rem", borderBottom: "1px solid var(--border)" }}>Produit</th>
                      <th style={{ textAlign: "center", padding: ".4rem .5rem", borderBottom: "1px solid var(--border)" }}>En commande</th>
                      <th style={{ textAlign: "center", padding: ".4rem .5rem", borderBottom: "1px solid var(--border)" }}>Qté retournée</th>
                      <th style={{ textAlign: "center", padding: ".4rem .5rem", borderBottom: "1px solid var(--border)" }}>Dont vendable</th>
                    </tr>
                  </thead>
                  <tbody>
                    {exchangeForm.returnLines.map((line, index) => (
                      <tr key={line.productId}>
                        <td style={{ padding: ".4rem .5rem" }}>{line.productName}</td>
                        <td style={{ padding: ".4rem .5rem", textAlign: "center" }}>{line.currentQuantity}</td>
                        <td style={{ padding: ".4rem .5rem", textAlign: "center" }}>
                          <input
                            type="number"
                            min={0}
                            max={line.currentQuantity}
                            value={line.returnedQuantity}
                            disabled={exchangePending}
                            style={{ width: "60px", textAlign: "center" }}
                            onChange={(event) => {
                              const val = Math.max(0, Math.min(line.currentQuantity, Number(event.target.value)));
                              setExchangeForm((prev) => {
                                if (!prev) return prev;
                                const next = [...prev.returnLines];
                                next[index] = {
                                  ...next[index],
                                  returnedQuantity: val,
                                  sellableQuantity: Math.min(next[index].sellableQuantity, val),
                                };
                                return { ...prev, returnLines: next };
                              });
                            }}
                          />
                        </td>
                        <td style={{ padding: ".4rem .5rem", textAlign: "center" }}>
                          <input
                            type="number"
                            min={0}
                            max={line.returnedQuantity}
                            value={line.sellableQuantity}
                            disabled={exchangePending || line.returnedQuantity === 0}
                            style={{ width: "60px", textAlign: "center" }}
                            onChange={(event) => {
                              const val = Math.max(0, Math.min(line.returnedQuantity, Number(event.target.value)));
                              setExchangeForm((prev) => {
                                if (!prev) return prev;
                                const next = [...prev.returnLines];
                                next[index] = { ...next[index], sellableQuantity: val };
                                return { ...prev, returnLines: next };
                              });
                            }}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Replacements section */}
            <section style={{ marginBottom: "1.5rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: ".75rem" }}>
                <h3 style={{ fontSize: ".92rem", margin: 0 }}>Produits de remplacement</h3>
                <button
                  type="button"
                  className="button-secondary"
                  style={{ padding: ".3rem .65rem", fontSize: ".82rem" }}
                  disabled={exchangePending}
                  onClick={() =>
                    setExchangeForm((prev) =>
                      prev
                        ? { ...prev, replacementLines: [...prev.replacementLines, { productId: "", quantity: 1 }] }
                        : prev
                    )
                  }
                >
                  + Ajouter un produit
                </button>
              </div>
              {exchangeForm.replacementLines.length === 0 ? (
                <p className="muted" style={{ fontSize: ".87rem", margin: 0 }}>Aucun produit de remplacement ajouté.</p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: ".5rem" }}>
                  {exchangeForm.replacementLines.map((line, index) => (
                    <div key={index} style={{ display: "flex", gap: ".5rem", alignItems: "center", flexWrap: "wrap" }}>
                      <input
                        type="number"
                        placeholder="ID produit"
                        value={line.productId}
                        min={1}
                        disabled={exchangePending}
                        style={{ width: "100px" }}
                        onChange={(event) => {
                          const val = event.target.value;
                          setExchangeForm((prev) => {
                            if (!prev) return prev;
                            const next = [...prev.replacementLines];
                            next[index] = { ...next[index], productId: val };
                            return { ...prev, replacementLines: next };
                          });
                        }}
                      />
                      <label style={{ fontSize: ".87rem" }}>
                        Qté :
                        <input
                          type="number"
                          min={1}
                          value={line.quantity}
                          disabled={exchangePending}
                          style={{ width: "60px", marginLeft: ".35rem" }}
                          onChange={(event) => {
                            const val = Math.max(1, Number(event.target.value));
                            setExchangeForm((prev) => {
                              if (!prev) return prev;
                              const next = [...prev.replacementLines];
                              next[index] = { ...next[index], quantity: val };
                              return { ...prev, replacementLines: next };
                            });
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        className="button-secondary"
                        style={{ padding: ".28rem .55rem", fontSize: ".8rem" }}
                        disabled={exchangePending}
                        onClick={() =>
                          setExchangeForm((prev) => {
                            if (!prev) return prev;
                            const next = prev.replacementLines.filter((_, i) => i !== index);
                            return { ...prev, replacementLines: next };
                          })
                        }
                      >
                        Supprimer
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {exchangeError ? (
              <p className="form-error" role="alert" style={{ marginBottom: ".9rem" }}>
                {exchangeError}
              </p>
            ) : null}

            <div style={{ display: "flex", gap: ".6rem", flexWrap: "wrap" }}>
              <button
                type="button"
                style={{ background: "#4034a8", color: "#fff" }}
                onClick={runExchange}
                disabled={exchangePending}
              >
                {exchangePending ? "En cours…" : "Confirmer l'échange"}
              </button>
              <button
                type="button"
                className="button-secondary"
                onClick={() => setExchangeForm(null)}
                disabled={exchangePending}
              >
                Annuler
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

const smallButtonStyle = { padding: ".35rem .6rem", fontSize: ".82rem" } as const;

const labelStyle = {
  marginBottom: ".15rem",
  fontSize: ".75rem",
  fontWeight: 700,
  letterSpacing: ".05em",
  textTransform: "uppercase",
} as const;

const valueStyle = { margin: 0, fontWeight: 600 } as const;
