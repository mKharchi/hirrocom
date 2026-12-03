import { and } from "@prisma/orm-postgres/orm-client";
import { db } from "@/prisma/db";
import { STATUS_META } from "@/lib/orders/status-meta";
import type { OrderStatus } from "@/lib/orders/types";
import type {
  NotificationActorSummary,
  NotificationType,
  SafeNotification,
} from "./types";

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type NotificationDbClient = typeof db | DbTransaction;

type NotificationActorRow = {
  id: number;
  name: string;
  username: string;
  archivedUsername?: string | null;
};

type NotificationRow = {
  id: number;
  recipientId: number;
  actorId: number | null;
  actor: NotificationActorRow | null;
  orderId: number | null;
  type: NotificationType;
  title: string;
  message: string;
  isRead: boolean;
  readAt: Date | null;
  createdAt: Date;
};

function toActorSummary(actor: NotificationActorRow | null): NotificationActorSummary | null {
  if (!actor) return null;
  return {
    id: actor.id,
    name: actor.name,
    username: actor.archivedUsername ?? actor.username,
  };
}

function toSafeNotification(row: NotificationRow): SafeNotification {
  return {
    id: row.id,
    recipientId: row.recipientId,
    actorId: row.actorId,
    actor: toActorSummary(row.actor),
    orderId: row.orderId,
    type: row.type,
    title: row.title,
    message: row.message,
    isRead: row.isRead,
    readAt: row.readAt,
    createdAt: row.createdAt,
  };
}

export type NotificationContent = {
  title: string;
  message: string;
};

export function buildOrderCreatedContent(params: {
  orderId: number;
  customerName: string;
  actorName?: string | null;
  assignedToCommercial?: boolean;
}): NotificationContent {
  if (params.assignedToCommercial) {
    return {
      title: `Nouvelle commande attribuée #${params.orderId}`,
      message: `Une commande #${params.orderId} pour ${params.customerName} vous a été attribuée.`,
    };
  }
  const actorLabel = params.actorName?.trim();
  return {
    title: `Nouvelle commande #${params.orderId}`,
    message: actorLabel
      ? `${actorLabel} a créé la commande #${params.orderId} pour ${params.customerName}.`
      : `Une nouvelle commande #${params.orderId} a été créée pour ${params.customerName}.`,
  };
}

export function buildOrderCancelledByCommercialContent(params: {
  orderId: number;
  commercialName: string;
  previousStatus: OrderStatus;
  nextStatus: "CANCELLED" | "CANCELLED_AFTER_SHIPMENT";
}): NotificationContent {
  const previousLabel = STATUS_META[params.previousStatus].label;
  const nextLabel = STATUS_META[params.nextStatus].label;
  if (params.nextStatus === "CANCELLED_AFTER_SHIPMENT") {
    return {
      title: `Annulation client après expédition — #${params.orderId}`,
      message: `${params.commercialName} a enregistré une annulation client sur la commande #${params.orderId} (${previousLabel} → ${nextLabel}).`,
    };
  }
  return {
    title: `Commande #${params.orderId} annulée`,
    message: `${params.commercialName} a annulé la commande #${params.orderId} (statut précédent : ${previousLabel}).`,
  };
}

export function buildOrderStatusChangedContent(params: {
  orderId: number;
  previousStatus: OrderStatus;
  nextStatus: OrderStatus;
  isExchange?: boolean;
}): NotificationContent {
  const previousLabel = STATUS_META[params.previousStatus].label;
  const nextLabel = STATUS_META[params.nextStatus].label;
  if (params.isExchange) {
    return {
      title: `Échange enregistré — Commande #${params.orderId}`,
      message: `La commande #${params.orderId} a fait l’objet d’un échange (${previousLabel} → ${nextLabel}) et attend une reconfirmation.`,
    };
  }
  return {
    title: `Commande #${params.orderId} — ${nextLabel}`,
    message: `Votre commande #${params.orderId} est passée de « ${previousLabel} » à « ${nextLabel} ».`,
  };
}

async function findActorSummary(
  client: NotificationDbClient,
  actorId: number | null | undefined
): Promise<NotificationActorSummary | null> {
  if (!actorId) return null;
  const actor = await client.orm.public.User.first({ id: actorId });
  if (!actor) return null;
  return {
    id: actor.id,
    name: actor.name,
    username: actor.archivedUsername ?? actor.username,
  };
}

/**
 * Persists an in-app notification for every active `SUPERADMIN` user inside the
 * provided database client/transaction, optionally excluding the actor.
 */
export async function notifyActiveSuperadmins(
  client: NotificationDbClient,
  params: {
    actorId?: number | null;
    orderId: number;
    type: NotificationType;
    title: string;
    message: string;
    excludeActor?: boolean;
  }
): Promise<SafeNotification[]> {
  const superadmins = await client.orm.public.User
    .where((u) => and(u.role.eq("SUPERADMIN"), u.isActive.eq(true)))
    .all();

  const recipients = params.excludeActor && params.actorId != null
    ? superadmins.filter((user) => user.id !== params.actorId)
    : superadmins;

  if (recipients.length === 0) return [];

  const actor = await findActorSummary(client, params.actorId);
  const created: SafeNotification[] = [];

  for (const recipient of recipients) {
    const row = await client.orm.public.Notification.create({
      recipientId: recipient.id,
      actorId: params.actorId ?? null,
      orderId: params.orderId,
      type: params.type,
      title: params.title,
      message: params.message,
    });
    created.push({
      id: row.id,
      recipientId: row.recipientId,
      actorId: row.actorId,
      actor,
      orderId: row.orderId,
      type: row.type,
      title: row.title,
      message: row.message,
      isRead: row.isRead,
      readAt: row.readAt,
      createdAt: row.createdAt,
    });
  }

  return created;
}

/**
 * Persists an in-app notification for the order's owning commercial when that
 * user is an active `COMMERCIAL` and is not the actor who triggered the event.
 */
export async function notifyOrderCommercial(
  client: NotificationDbClient,
  params: {
    commercialId: number;
    actorId?: number | null;
    orderId: number;
    type: NotificationType;
    title: string;
    message: string;
  }
): Promise<SafeNotification | null> {
  if (params.actorId != null && params.commercialId === params.actorId) {
    return null;
  }

  const owner = await client.orm.public.User.first({ id: params.commercialId });
  if (!owner || !owner.isActive || owner.role !== "COMMERCIAL") {
    return null;
  }

  const actor = await findActorSummary(client, params.actorId);
  const row = await client.orm.public.Notification.create({
    recipientId: owner.id,
    actorId: params.actorId ?? null,
    orderId: params.orderId,
    type: params.type,
    title: params.title,
    message: params.message,
  });

  return {
    id: row.id,
    recipientId: row.recipientId,
    actorId: row.actorId,
    actor,
    orderId: row.orderId,
    type: row.type,
    title: row.title,
    message: row.message,
    isRead: row.isRead,
    readAt: row.readAt,
    createdAt: row.createdAt,
  };
}

export type ListNotificationsOptions = {
  unreadOnly?: boolean;
  limit?: number;
  cursor?: number;
};

export async function listNotifications(
  recipientId: number,
  options: ListNotificationsOptions = {}
): Promise<{
  data: SafeNotification[];
  unreadCount: number;
  nextCursor: number | null;
}> {
  const limit =
    options.limit && options.limit > 0 ? Math.min(options.limit, 100) : 20;

  let query = db.orm.public.Notification
    .where((n) =>
      options.unreadOnly
        ? and(n.recipientId.eq(recipientId), n.isRead.eq(false))
        : n.recipientId.eq(recipientId)
    )
    .include("actor", (a) => a.select("id", "name", "username", "archivedUsername"))
    .orderBy([(n) => n.createdAt.desc(), (n) => n.id.desc()]);

  if (options.cursor) {
    query = query.cursor({ id: options.cursor });
  }

  const [rows, unreadAggregate] = await Promise.all([
    query.limit(limit + 1).all(),
    db.orm.public.Notification
      .where((n) => and(n.recipientId.eq(recipientId), n.isRead.eq(false)))
      .aggregate((a) => ({ total: a.count() })),
  ]);

  const hasNextPage = rows.length > limit;
  const data = rows
    .slice(0, limit)
    .map((row) => toSafeNotification(row as unknown as NotificationRow));

  return {
    data,
    unreadCount: unreadAggregate.total,
    nextCursor: hasNextPage ? data.at(-1)?.id ?? null : null,
  };
}

export type MarkNotificationReadResult =
  | { ok: true; notification: SafeNotification }
  | { ok: false; reason: "not_found" };

export async function markNotificationRead(
  recipientId: number,
  notificationId: number
): Promise<MarkNotificationReadResult> {
  await db.orm.public.Notification
    .where((n) =>
      and(
        n.id.eq(notificationId),
        n.recipientId.eq(recipientId),
        n.isRead.eq(false)
      )
    )
    .updateAndCount({ isRead: true, readAt: new Date() });

  const row = await db.orm.public.Notification
    .where((n) => and(n.id.eq(notificationId), n.recipientId.eq(recipientId)))
    .include("actor", (a) => a.select("id", "name", "username", "archivedUsername"))
    .first();

  if (!row) {
    return { ok: false, reason: "not_found" };
  }

  return {
    ok: true,
    notification: toSafeNotification(row as unknown as NotificationRow),
  };
}

export async function markAllNotificationsRead(
  recipientId: number
): Promise<{ updatedCount: number }> {
  const updatedCount = await db.orm.public.Notification
    .where((n) => and(n.recipientId.eq(recipientId), n.isRead.eq(false)))
    .updateAndCount({ isRead: true, readAt: new Date() });

  return { updatedCount };
}
