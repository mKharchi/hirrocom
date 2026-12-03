import type { UserRole } from "@/lib/auth/types";
import type { SafeOrder, SerializedOrderCarrierReturn, SerializedOrderExchange } from "@/lib/orders/types";
import { fetchJson } from "./fetch";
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
