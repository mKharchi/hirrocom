import type { UserRole } from "@/lib/auth/types";
import type { OrderStatus } from "@/lib/orders/types";

/**
 * Scoped query keys — includes userId and role so a session switch
 * never reuses another user's cached data.
 */
export const orderKeys = {
  all: (userId: number, role: UserRole) => ["orders", userId, role] as const,

  list: (
    userId: number,
    role: UserRole,
    filters: Record<string, string | number | undefined>
  ) => ["orders", userId, role, "list", filters] as const,

  detail: (userId: number, role: UserRole, orderId: number) =>
    ["orders", userId, role, "detail", orderId] as const,
};

export const userKeys = {
  commercials: (userId: number, role: UserRole) =>
    ["users", userId, role, "commercials"] as const,
};

export const productKeys = {
  list: (
    userId: number,
    role: UserRole,
    filters?: Record<string, string | number | undefined>
  ) => ["products", userId, role, "list", filters ?? {}] as const,
};

export const notificationKeys = {
  all: (userId: number, role: UserRole) => ["notifications", userId, role] as const,

  list: (
    userId: number,
    role: UserRole,
    filters?: { unreadOnly?: boolean; limit?: number; cursor?: number }
  ) => ["notifications", userId, role, "list", filters ?? {}] as const,
};

/** Builds a URL query string from an order filters record. */
export function buildOrderParams(
  filters: {
    status?: OrderStatus | "";
    commercialId?: string;
    search?: string;
    wilaya?: string;
    from?: string;
    to?: string;
    bucket?: "today" | "earlier";
    limit?: number;
    cursor?: number;
  }
): string {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.commercialId) params.set("commercialId", filters.commercialId);
  if (filters.search?.trim()) params.set("search", filters.search.trim());
  if (filters.wilaya?.trim()) params.set("wilaya", filters.wilaya.trim());
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.bucket) params.set("bucket", filters.bucket);
  params.set("limit", String(filters.limit ?? 50));
  if (filters.cursor) params.set("cursor", String(filters.cursor));
  return params.toString();
}
