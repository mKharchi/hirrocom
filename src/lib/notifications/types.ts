export const NOTIFICATION_TYPES = [
  "ORDER_CREATED",
  "ORDER_CANCELLED",
  "ORDER_STATUS_CHANGED",
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export type NotificationActorSummary = {
  id: number;
  name: string;
  username: string;
};

export type SafeNotification = {
  id: number;
  recipientId: number;
  actorId: number | null;
  actor: NotificationActorSummary | null;
  orderId: number | null;
  type: NotificationType;
  title: string;
  message: string;
  isRead: boolean;
  readAt: Date | null;
  createdAt: Date;
};

export type SerializedNotification = Omit<SafeNotification, "readAt" | "createdAt"> & {
  readAt: string | null;
  createdAt: string;
};

export type NotificationListResponse = {
  data: SerializedNotification[];
  unreadCount: number;
  nextCursor: number | null;
};
