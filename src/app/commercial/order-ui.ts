import type { OrderStatus, SafeOrder, SafeOrderCarrierReturn, SafeOrderExchange, SerializedOrderCarrierReturn, SerializedOrderExchange } from "@/lib/orders/types";
import type { OrderListItem } from "@/lib/query/orders";
import {
  computeOrderReduction,
  formatReductionLabel,
  type ReductionPreview,
  type ReductionType,
} from "@/lib/orders/cart";

export {
  computeOrderReduction as computeReduction,
  formatReductionLabel,
  type ReductionPreview,
  type ReductionType,
};

/**
 * Order shape safe to hand to client components (dates as ISO strings).
 *
 * The reduction fields are optional on purpose: the API does not expose them
 * yet, so the UI keeps working until the backend starts returning them.
 */
export type ClientOrderExchange = SerializedOrderExchange;
export type ClientOrderCarrierReturn = SerializedOrderCarrierReturn;

export type ClientOrder = Omit<SafeOrder, "createdAt" | "updatedAt" | "exchanges" | "carrierReturns"> & {
  createdAt: string;
  updatedAt: string;
  exchanges?: ClientOrderExchange[];
  carrierReturns?: ClientOrderCarrierReturn[];
  subtotalAmount?: string | number | null;
  reductionType?: string | null;
  reductionValue?: string | number | null;
  reductionAmount?: string | number | null;
};

function toIso(value: string | Date): string {
  return typeof value === "string" ? new Date(value).toISOString() : value.toISOString();
}

function serializeExchange(exchange: SafeOrderExchange | SerializedOrderExchange): ClientOrderExchange {
  return { ...exchange, createdAt: toIso(exchange.createdAt) };
}

function serializeCarrierReturn(cr: SafeOrderCarrierReturn | SerializedOrderCarrierReturn): ClientOrderCarrierReturn {
  return { ...cr, createdAt: toIso(cr.createdAt) };
}

export function toClientOrder(order: SafeOrder | ClientOrder | OrderListItem): ClientOrder {
  const raw = order as SafeOrder & { createdAt: string | Date; updatedAt: string | Date };
  return {
    ...raw,
    exchanges: raw.exchanges ? raw.exchanges.map(serializeExchange) : undefined,
    carrierReturns: raw.carrierReturns ? raw.carrierReturns.map(serializeCarrierReturn) : undefined,
    createdAt: toIso(raw.createdAt),
    updatedAt: toIso(raw.updatedAt),
  };
}

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING: "En attente",
  CONFIRMED: "Confirmée",
  PREPARING: "En préparation",
  READY: "Prête",
  SHIPPED: "Expédiée",
  DELIVERED: "Livrée",
  CANCELLED: "Annulée",
  CANCELLED_AFTER_SHIPMENT: "Annulée après expédition",
  RETURNED: "Retournée",
};

export const ORDER_STATUS_BADGES: Record<OrderStatus, string> = {
  PENDING: "badge badge-muted",
  CONFIRMED: "badge badge-info",
  PREPARING: "badge badge-warning",
  READY: "badge badge-success",
  SHIPPED: "badge badge-muted",
  DELIVERED: "badge badge-success",
  CANCELLED: "badge badge-danger",
  CANCELLED_AFTER_SHIPMENT: "badge badge-danger",
  RETURNED: "badge badge-muted",
};

export const ORDER_STATUS_OPTIONS: { value: OrderStatus; label: string }[] = (
  Object.keys(ORDER_STATUS_LABELS) as OrderStatus[]
).map((value) => ({ value, label: ORDER_STATUS_LABELS[value] }));

export function formatPrice(value: string | number): string {
  return `${Number(value).toLocaleString("fr-FR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} DA`;
}

export function lineTotal(unitPrice: string | number, quantity: number): number {
  return Number(unitPrice) * quantity;
}

export function formatDate(value: string): string {
  return new Date(value).toLocaleDateString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function formatDateTime(value: string): string {
  return new Date(value).toLocaleString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function orderTotal(order: ClientOrder): number {
  return order.items.reduce(
    (total, item) => total + lineTotal(item.unitPrice, item.quantity),
    0
  );
}

/* -------------------------------------------------------------------------- */
/* Réductions commerciales                                                    */
/* -------------------------------------------------------------------------- */

export const REDUCTION_TYPE_OPTIONS: { value: ReductionType; label: string }[] = [
  { value: "NONE", label: "Aucune réduction" },
  { value: "PERCENTAGE", label: "Pourcentage (%)" },
  { value: "FIXED", label: "Montant fixe (DA)" },
];

export const REDUCTION_TYPE_LABELS: Record<ReductionType, string> = {
  NONE: "Aucune réduction",
  PERCENTAGE: "Pourcentage",
  FIXED: "Montant fixe",
};

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function toFiniteNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Normalise un type de réduction venant du client ou de l'API. */
export function normalizeReductionType(
  value: string | null | undefined
): ReductionType | null {
  if (!value) return null;
  const normalized = value.trim().toUpperCase();
  if (["NONE", "AUCUNE", "NO_REDUCTION", "NO"].includes(normalized)) return "NONE";
  if (["PERCENTAGE", "PERCENT", "POURCENTAGE", "PCT", "%"].includes(normalized)) {
    return "PERCENTAGE";
  }
  if (["FIXED", "FIXED_AMOUNT", "AMOUNT", "MONTANT", "MONTANT_FIXE"].includes(normalized)) {
    return "FIXED";
  }
  return null;
}

export type OrderFinancials = {
  subtotal: number;
  reductionAmount: number;
  total: number;
  reductionType: ReductionType | null;
  reductionValue: number | null;
  /** Vrai dès qu'une réduction (ou un écart sous-total / total) est visible. */
  hasReduction: boolean;
};

/**
 * Résout sous-total, réduction et total d'une commande.
 * Tolère l'absence des champs de réduction tant que l'API ne les renvoie pas.
 */
export function orderFinancials(order: ClientOrder): OrderFinancials {
  const itemsSubtotal = round2(orderTotal(order));
  const subtotalField = toFiniteNumber(order.subtotalAmount);
  const subtotal = subtotalField !== null ? round2(subtotalField) : itemsSubtotal;

  const totalField = toFiniteNumber(order.totalAmount);
  const total = totalField !== null ? round2(totalField) : subtotal;

  const reductionType = normalizeReductionType(order.reductionType);
  const reductionValue = toFiniteNumber(order.reductionValue);
  const reductionField = toFiniteNumber(order.reductionAmount);
  const derived = round2(Math.max(0, subtotal - total));
  const reductionAmount = reductionField !== null ? round2(reductionField) : derived;

  const hasReduction =
    (reductionType !== null && reductionType !== "NONE") ||
    reductionAmount > 0 ||
    (reductionValue !== null && reductionValue > 0);

  return {
    subtotal,
    reductionAmount,
    total,
    reductionType,
    reductionValue,
    hasReduction,
  };
}
