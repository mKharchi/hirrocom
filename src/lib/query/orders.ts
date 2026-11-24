import type { UserRole } from "@/lib/auth/types";
import type { SafeOrder } from "@/lib/orders/types";
import { buildOrderParams } from "./keys";

type OrderListResponse = { data: SafeOrder[]; nextCursor: number | null };

export type OrderFilters = {
  status?: SafeOrder["status"] | "";
  commercialId?: string;
  search?: string;
  wilaya?: string;
  from?: string;
  to?: string;
  limit?: number;
  cursor?: number;
};

class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.status = status;
  }
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    const payload = await res.json().catch(() => null);
    const message =
      (payload as { error?: { message?: string } })?.error?.message ??
      `HTTP ${res.status}`;
    const err = new ApiError(message, res.status);
    throw err;
  }
  return res.json() as Promise<T>;
}

export function buildOrderListQueryFn(filters: OrderFilters) {
  return () =>
    fetchJson<OrderListResponse>(
      `/api/v1/orders?${buildOrderParams(filters)}`
    );
}

/** Default options for the order list query — 30-second stale/interval. */
export function orderListQueryOptions(
  userId: number,
  role: UserRole,
  filters: OrderFilters,
  initialData?: OrderListResponse
) {
  return {
    staleTime: 30_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    initialData,
    queryFn: buildOrderListQueryFn(filters),
  };
}
