import type { OrderStatus } from "@/lib/orders/types";

export const STATUS_ORDER: OrderStatus[] = [
  "PENDING",
  "CONFIRMED",
  "PREPARING",
  "READY",
  "SHIPPED",
  "DELIVERED",
  "CANCELLED",
];

export const STATUS_META: Record<
  OrderStatus,
  { label: string; background: string; color: string; border: string }
> = {
  PENDING: {
    label: "En attente",
    background: "#f2f4f7",
    color: "#667085",
    border: "#d0d5dd",
  },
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

export const CANCELLABLE_STATUSES: OrderStatus[] = STATUS_ORDER.filter(
  (status) => status !== "CANCELLED"
);
