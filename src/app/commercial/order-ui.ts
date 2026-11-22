import type { OrderStatus, SafeOrder } from "@/lib/orders/types";

/**
 * Order shape safe to hand to client components (dates as ISO strings).
 *
 * The reduction fields are optional on purpose: the API does not expose them
 * yet, so the UI keeps working until the backend starts returning them.
 */
export type ClientOrder = Omit<SafeOrder, "createdAt" | "updatedAt"> & {
  createdAt: string;
  updatedAt: string;
  subtotalAmount?: string | number | null;
  reductionType?: string | null;
  reductionValue?: string | number | null;
  reductionAmount?: string | number | null;
};

function toIso(value: string | Date): string {
  return typeof value === "string" ? new Date(value).toISOString() : value.toISOString();
}

export function toClientOrder(order: SafeOrder | ClientOrder): ClientOrder {
  return {
    ...order,
    createdAt: toIso(order.createdAt),
    updatedAt: toIso(order.updatedAt),
  };
}

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  CONFIRMED: "Confirmée",
  PREPARING: "En préparation",
  READY: "Prête",
  SHIPPED: "Expédiée",
  DELIVERED: "Livrée",
  CANCELLED: "Annulée",
};

export const ORDER_STATUS_BADGES: Record<OrderStatus, string> = {
  CONFIRMED: "badge badge-info",
  PREPARING: "badge badge-warning",
  READY: "badge badge-success",
  SHIPPED: "badge badge-muted",
  DELIVERED: "badge badge-success",
  CANCELLED: "badge badge-danger",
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

/** Types de réduction proposés au commercial lors du passage de commande. */
export type ReductionType = "NONE" | "PERCENTAGE" | "FIXED";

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

export type ReductionPreview = {
  subtotal: number;
  reductionAmount: number;
  total: number;
};

/**
 * Calcule l'aperçu de la réduction côté UI. Le montant est borné pour ne jamais
 * dépasser le sous-total ni produire un total négatif.
 */
export function computeReduction(
  subtotal: number,
  type: ReductionType,
  rawValue: string | number | null | undefined
): ReductionPreview {
  const base = Number.isFinite(subtotal) && subtotal > 0 ? round2(subtotal) : 0;
  const value = toFiniteNumber(rawValue);
  let reductionAmount = 0;

  if (type === "PERCENTAGE" && value !== null && value > 0) {
    reductionAmount = (base * Math.min(value, 100)) / 100;
  } else if (type === "FIXED" && value !== null && value > 0) {
    reductionAmount = Math.min(value, base);
  }

  const bounded = round2(Math.max(0, Math.min(reductionAmount, base)));
  return { subtotal: base, reductionAmount: bounded, total: round2(base - bounded) };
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

/** Libellé lisible d'une réduction, ex. « Réduction (10 %) » ou « (500,00 DA) ». */
export function formatReductionLabel(
  type: ReductionType | null,
  value: number | null
): string {
  if (value === null || !Number.isFinite(value)) return "Réduction";
  if (type === "PERCENTAGE") {
    return `Réduction (${value.toLocaleString("fr-FR", {
      maximumFractionDigits: 2,
    })} %)`;
  }
  if (type === "FIXED") return `Réduction (${formatPrice(value)})`;
  return "Réduction";
}
