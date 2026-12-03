import type { UserRole } from "@/lib/auth/types";
import type {
  NotificationListResponse,
  SerializedNotification,
} from "@/lib/notifications/types";
import { fetchJson } from "./fetch";
import { notificationKeys } from "./keys";

export type NotificationQueryFilters = {
  unreadOnly?: boolean;
  limit?: number;
  cursor?: number;
};

export function buildNotificationParams(filters: NotificationQueryFilters = {}): string {
  const params = new URLSearchParams();
  if (filters.unreadOnly !== undefined) {
    params.set("unreadOnly", String(filters.unreadOnly));
  }
  params.set("limit", String(filters.limit ?? 20));
  if (filters.cursor !== undefined) {
    params.set("cursor", String(filters.cursor));
  }
  return params.toString();
}

export function fetchNotifications(
  filters: NotificationQueryFilters = {}
): Promise<NotificationListResponse> {
  return fetchJson<NotificationListResponse>(
    `/api/v1/notifications?${buildNotificationParams(filters)}`
  );
}

export function markNotificationReadRequest(
  notificationId: number
): Promise<{ data: SerializedNotification }> {
  return fetchJson<{ data: SerializedNotification }>(
    `/api/v1/notifications/${notificationId}/read`,
    { method: "PATCH" }
  );
}

export function markAllNotificationsReadRequest(): Promise<{
  data: { updatedCount: number };
}> {
  return fetchJson<{ data: { updatedCount: number } }>(
    "/api/v1/notifications/read-all",
    { method: "POST" }
  );
}

export function notificationsQueryOptions(
  userId: number,
  role: UserRole,
  filters: NotificationQueryFilters = { limit: 20 }
) {
  return {
    queryKey: notificationKeys.list(userId, role, filters),
    staleTime: 30_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    queryFn: () => fetchNotifications(filters),
  };
}
