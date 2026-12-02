import type { OrderStatus } from "@/lib/orders/types";

export const STATUS_ORDER: OrderStatus[] = [
  "PENDING",
  "CONFIRMED",
  "PREPARING",
  "READY",
  "SHIPPED",
  "DELIVERED",
  "CANCELLED",
  "CANCELLED_AFTER_SHIPMENT",
  "RETURNED",
];

export const STATUS_META: Record<
  OrderStatus,
  { label: string; background: string; color: string; border: string }
> = {
  PENDING: {
    label: "En attente",
    background: "#fff0c2",
    color: "#7a3e00",
    border: "#e8a317",
  },
  CONFIRMED: {
    label: "Confirmée",
    background: "#e6f8ee",
    color: "#087443",
    border: "#9bd8b5",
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
  CANCELLED_AFTER_SHIPMENT: {
    label: "Annulée après expédition",
    background: "#fff0e6",
    color: "#9a3412",
    border: "#fdc9a3",
  },
  RETURNED: {
    label: "Retournée",
    background: "#fdf4ff",
    color: "#6b21a8",
    border: "#e9c8f9",
  },
};

/** Statuses from which a standard (pre-shipment) cancellation is allowed. */
export const CANCELLABLE_STATUSES: OrderStatus[] = [
  "PENDING",
  "CONFIRMED",
  "PREPARING",
  "READY",
];
