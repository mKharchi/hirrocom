import type { UserRole } from "@/lib/auth/types";
import type { SafeOrder, SerializedOrderCarrierReturn, SerializedOrderExchange } from "@/lib/orders/types";
import { buildOrderParams, orderKeys } from "./keys";

export type OrderListItem = Omit<SafeOrder, "createdAt" | "updatedAt" | "exchanges" | "carrierReturns"> & {
  createdAt: string;
  updatedAt: string;
  exchanges?: SerializedOrderExchange[];
  carrierReturns?: SerializedOrderCarrierReturn[];
  subtotalAmount?: string | number | null;
  reductionType?: string | null;
  reductionValue?: string | number | null;
  reductionAmount?: string | number | null;
};

export type OrderListResponse = {
  data: OrderListItem[];
  nextCursor: number | null;
};

export type OrderFilters = {
  status?: SafeOrder["status"] | "";
  commercialId?: string;
  search?: string;
  wilaya?: string;
  from?: string;
  to?: string;
  bucket?: "today" | "earlier";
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

export function buildOrderListQueryFn(filters: OrderFilters, cursor?: number) {
  return () =>
    fetchJson<OrderListResponse>(
      `/api/v1/orders?${buildOrderParams({ ...filters, cursor })}`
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
    queryKey: orderKeys.list(userId, role, filters),
    staleTime: 30_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    initialData,
    queryFn: buildOrderListQueryFn(filters),
  };
}
