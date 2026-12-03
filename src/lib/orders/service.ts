import { or } from "@prisma/orm-postgres/orm-client";
import { db } from "@/prisma/db";
import type {
  SafeCarrierReturnItem,
  SafeOrder,
  SafeOrderCarrierReturn,
  SafeOrderExchange,
  SafeOrderExchangeReturn,
  SafeOrderItem,
  SafeOrderUser,
} from "./types";
import {
  createOrderSchema,
  exchangeOrderSchema,
  notesSchema,
  receiveReturnSchema,
  type CreateOrderInput,
  type ExchangeOrderInput,
  type ReceiveReturnInput,
} from "./validation";
import { AuthorizationError, type SafeUser, type UserRole } from "@/lib/auth/types";
import { canCancelOrders, canExchangeOrders, canReceiveReturn } from "@/lib/auth/permissions";
import { dispatchExternalNotificationChannels } from "@/lib/notifications/channels";
import {
  buildOrderCancelledByCommercialContent,
  buildOrderCreatedContent,
  buildOrderStatusChangedContent,
  notifyActiveSuperadmins,
  notifyOrderCommercial,
  type NotificationDbClient,
} from "@/lib/notifications/service";
import type { SafeNotification } from "@/lib/notifications/types";
import { getAlgiersDayBoundary } from "./date";
import { CANCELLABLE_STATUSES } from "./status-meta";

type OrderRow = {
  id: number;
  commercialId: number;
  commercial: (SafeOrderUser & { archivedUsername?: string | null }) | null;
  preparedById: number | null;
  preparedBy: (SafeOrderUser & { archivedUsername?: string | null }) | null;
  customerName: string;
  customerPhone: string;
  wilaya: string;
  commune: string;
  subtotalAmount: string;
  reductionType: SafeOrder["reductionType"];
  reductionValue: string | null;
  reductionAmount: string;
  totalAmount: string;
  status: SafeOrder["status"];
  notes: string | null;
  items: {
    id: number;
    productId: number;
    productReference: number;
    productName: string;
    quantity: number;
    unitPrice: string;
  }[];
  exchanges?: {
    id: number;
    actorId: number;
    actor: (SafeOrderUser & { archivedUsername?: string | null }) | null;
    previousStatus: SafeOrder["status"];
    nextStatus: SafeOrder["status"];
    previousItems: string;
    newItems: string;
    returnedItems: string;
    replacementItems: string;
    previousTotalAmount: string;
    newTotalAmount: string;
    createdAt: Date;
  }[];
  carrierReturns?: {
    id: number;
    actorId: number;
    actor: (SafeOrderUser & { archivedUsername?: string | null }) | null;
    returnedItems: string;
    notes: string | null;
    createdAt: Date;
  }[];
  createdAt: Date;
  updatedAt: Date;
};

function toSafeOrderItem(item: OrderRow["items"][number]): SafeOrderItem {
  return {
    id: item.id,
    productId: item.productId,
    productReference: item.productReference,
    productName: item.productName,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
  };
}

function parseExchangeSnapshot<T>(value: string): T {
  return JSON.parse(value) as T;
}

function toSafeOrder(order: OrderRow): SafeOrder {
  const displayUser = (user: OrderRow["commercial"]): SafeOrderUser | null =>
    user ? { id: user.id, name: user.name, username: user.archivedUsername ?? user.username } : null;
  return {
    id: order.id,
    commercialId: order.commercialId,
    commercial: displayUser(order.commercial),
    preparedById: order.preparedById,
    preparedBy: displayUser(order.preparedBy),
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    wilaya: order.wilaya,
    commune: order.commune,
    subtotalAmount: order.subtotalAmount,
    reductionType: order.reductionType,
    reductionValue: order.reductionValue,
    reductionAmount: order.reductionAmount,
    totalAmount: order.totalAmount,
    status: order.status,
    notes: order.notes,
    items: order.items.map(toSafeOrderItem),
    ...(order.exchanges
      ? {
          exchanges: order.exchanges.map(
            (exchange): SafeOrderExchange => ({
              id: exchange.id,
              actorId: exchange.actorId,
              actor: displayUser(exchange.actor),
              previousStatus: exchange.previousStatus,
              nextStatus: exchange.nextStatus,
              previousItems: parseExchangeSnapshot<SafeOrderItem[]>(exchange.previousItems),
              newItems: parseExchangeSnapshot<SafeOrderItem[]>(exchange.newItems),
              returnedItems: parseExchangeSnapshot<SafeOrderExchangeReturn[]>(exchange.returnedItems),
              replacementItems: parseExchangeSnapshot<SafeOrderItem[]>(exchange.replacementItems),
              previousTotalAmount: exchange.previousTotalAmount,
              newTotalAmount: exchange.newTotalAmount,
              createdAt: exchange.createdAt,
            })
          ),
        }
      : {}),
    ...(order.carrierReturns
      ? {
          carrierReturns: order.carrierReturns.map(
            (cr): SafeOrderCarrierReturn => ({
              id: cr.id,
              actorId: cr.actorId,
              actor: displayUser(cr.actor),
              returnedItems: parseExchangeSnapshot<SafeCarrierReturnItem[]>(cr.returnedItems),
              notes: cr.notes,
              createdAt: cr.createdAt,
            })
          ),
        }
      : {}),
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

// Narrow query helpers duplicate the same include shape on every read.
// Using `any` for the fluent chain here keeps call sites simple; the
// return value is always cast back to OrderRow through toSafeOrder.
/* eslint-disable @typescript-eslint/no-explicit-any */
function withOrderIncludes(query: any, includeExchanges = false) {
  let result = query
    .include("commercial", (c: any) => c.select("id", "name", "username", "archivedUsername"))
    .include("preparedBy", (c: any) => c.select("id", "name", "username", "archivedUsername"))
    .include("items", (i: any) =>
      i.select("id", "productId", "productReference", "productName", "quantity", "unitPrice")
    );
  if (includeExchanges) {
    result = result
      .include("exchanges", (e: any) =>
        e.orderBy((exchange: any) => exchange.createdAt.desc())
          .include("actor", (actor: any) => actor.select("id", "name", "username", "archivedUsername"))
      )
      .include("carrierReturns", (cr: any) =>
        cr.orderBy((r: any) => r.createdAt.desc())
          .include("actor", (actor: any) => actor.select("id", "name", "username", "archivedUsername"))
      );
  }
  return result;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export type CreateOrderResult =
  | { ok: true; order: SafeOrder }
  | { ok: false; reason: "unavailable_products"; productIds: number[] };

export type ResolveOrderCommercialResult =
  | { ok: true; commercialId: number }
  | { ok: false; message: string };

/**
 * Resolves the authoritative order owner (`Order.commercialId`) for an authenticated order creator:
 * - `COMMERCIAL`: always self (`actor.id`).
 * - `SUPERADMIN`: defaults to self (`actor.id`) when omitted or self-targeted; otherwise must target a valid `COMMERCIAL`.
 * - `ORDER_MANAGER`: must explicitly specify an existing `COMMERCIAL` user.
 */
export async function resolveOrderCommercialId(
  actor: Pick<SafeUser, "id" | "role">,
  requestedCommercialId?: number
): Promise<ResolveOrderCommercialResult> {
  if (actor.role === "COMMERCIAL") {
    return { ok: true, commercialId: actor.id };
  }

  if (actor.role === "SUPERADMIN") {
    if (requestedCommercialId === undefined || requestedCommercialId === actor.id) {
      return { ok: true, commercialId: actor.id };
    }
    const target = await db.orm.public.User.first({ id: requestedCommercialId });
    if (!target || !target.isActive || target.role !== "COMMERCIAL") {
      return { ok: false, message: "Le commercial responsable est invalide." };
    }
    return { ok: true, commercialId: target.id };
  }

  if (actor.role === "ORDER_MANAGER") {
    if (!requestedCommercialId) {
      return {
        ok: false,
        message: "Un commercial responsable est requis pour cette commande.",
      };
    }
    const target = await db.orm.public.User.first({ id: requestedCommercialId });
    if (!target || !target.isActive || target.role !== "COMMERCIAL") {
      return { ok: false, message: "Le commercial responsable est invalide." };
    }
    return { ok: true, commercialId: target.id };
  }

  throw new AuthorizationError("Ce rôle ne peut pas créer de commande.");
}

export async function createOrder(
  input: CreateOrderInput,
  commercialId: number,
  actorId: number = commercialId
): Promise<CreateOrderResult> {
  const parsed = createOrderSchema.parse(input);
  const notes = parsed.notes ?? null;

  const txOutcome = await db.transaction(async (tx) => {
    const productIds = parsed.items.map((item) => item.productId);
    const products = await tx.orm.public.Product.where((p) =>
      p.id.in(productIds)
    ).all();

    const productsById = new Map(products.map((p) => [p.id, p]));
    const unavailable = parsed.items.filter((item) => {
      const product = productsById.get(item.productId);
      return !product || product.archivedAt !== null || !product.isAvailable || product.stockQuantity < item.quantity;
    });

    if (unavailable.length > 0) {
      return {
        result: {
          ok: false as const,
          reason: "unavailable_products" as const,
          productIds: unavailable.map((item) => item.productId),
        },
        notifications: [] as SafeNotification[],
      };
    }

    let subtotalCentimes = 0;
    for (const item of parsed.items) {
      const product = productsById.get(item.productId)!;
      subtotalCentimes += Math.round(Number(product.price) * 100) * item.quantity;
    }

    const subtotal = subtotalCentimes / 100;
    let reductionAmount = 0;
    let reductionType: "PERCENTAGE" | "FIXED" | null = null;
    let reductionValue: string | null = null;

    if (parsed.reductionType && parsed.reductionValue != null && parsed.reductionValue > 0) {
      reductionType = parsed.reductionType;
      reductionValue = parsed.reductionValue.toFixed(2);

      if (reductionType === "PERCENTAGE") {
        const pct = Math.min(100, Math.max(0, parsed.reductionValue));
        reductionAmount = Math.round(subtotalCentimes * (pct / 100)) / 100;
      } else if (reductionType === "FIXED") {
        reductionAmount = Math.min(subtotal, Math.max(0, parsed.reductionValue));
      }
    }

    reductionAmount = Math.min(subtotal, Math.max(0, reductionAmount));
    const totalAmount = Math.max(0, subtotal - reductionAmount);

    // Conditional decrements make concurrent order creation fail safely instead of overselling.
    for (const item of parsed.items) {
      const result = await tx.execute(
        tx.raw.sql`
          UPDATE "public"."Product"
          SET "stockQuantity" = "stockQuantity" - ${item.quantity},
              "isAvailable" = CASE WHEN "stockQuantity" - ${item.quantity} = 0 THEN false ELSE "isAvailable" END
          WHERE "id" = ${item.productId}
            AND "archivedAt" IS NULL
            AND "isAvailable" = true
            AND "stockQuantity" >= ${item.quantity}
        `.affectedCount().build()
      );
      if (result.affectedRows !== 1) {
        return {
          result: { ok: false as const, reason: "unavailable_products" as const, productIds: [item.productId] },
          notifications: [] as SafeNotification[],
        };
      }
    }

    const order = await tx.orm.public.Order.create({
      commercialId,
      customerName: parsed.customerName,
      customerPhone: parsed.customerPhone,
      wilaya: parsed.wilaya,
      commune: parsed.commune,
      subtotalAmount: subtotal.toFixed(2),
      reductionType,
      reductionValue,
      reductionAmount: reductionAmount.toFixed(2),
      totalAmount: totalAmount.toFixed(2),
      status: "PENDING",
      notes,
    });

    for (const item of parsed.items) {
      const product = productsById.get(item.productId)!;
      await tx.orm.public.OrderItem.create({
        orderId: order.id,
        productId: product.id,
        productReference: product.reference,
        productName: product.name,
        quantity: item.quantity,
        unitPrice: product.price,
      });
    }

    const full = await withOrderIncludes(tx.orm.public.Order.where({ id: order.id })).first();
    const safeOrder = toSafeOrder(full as OrderRow);
    const actorName =
      actorId === commercialId
        ? safeOrder.commercial?.name ?? null
        : (await tx.orm.public.User.first({ id: actorId }))?.name ?? null;

    const adminNotifs = await notifyActiveSuperadmins(tx, {
      actorId,
      orderId: order.id,
      type: "ORDER_CREATED",
      ...buildOrderCreatedContent({
        orderId: order.id,
        customerName: parsed.customerName,
        actorName,
      }),
      excludeActor: true,
    });

    const commercialNotif = await notifyOrderCommercial(tx, {
      commercialId,
      actorId,
      orderId: order.id,
      type: "ORDER_CREATED",
      ...buildOrderCreatedContent({
        orderId: order.id,
        customerName: parsed.customerName,
        assignedToCommercial: true,
      }),
    });

    return {
      result: { ok: true as const, order: safeOrder },
      notifications: commercialNotif ? [...adminNotifs, commercialNotif] : adminNotifs,
    };
  });

  if (txOutcome.result.ok) {
    await dispatchCommittedNotifications(txOutcome.notifications);
  }
  return txOutcome.result;
}

export type ListOrdersOptions = {
  commercialId?: number;
  /** Limits results to orders currently assigned to a given preparer. */
  preparedById?: number;
  status?: SafeOrder["status"];
  search?: string;
  wilaya?: string;
  /** Inclusive start date, formatted as `YYYY-MM-DD`. */
  from?: string;
  /** Inclusive end date, formatted as `YYYY-MM-DD`. */
  to?: string;
  limit?: number;
  cursor?: number;
  bucket?: "today" | "earlier";
  /** When true, each order includes its exchange history. */
  includeExchanges?: boolean;
};

/* eslint-disable @typescript-eslint/no-explicit-any */
function applyOrderFilters(query: any, options: ListOrdersOptions) {
  if (options.bucket) {
    const boundary = getAlgiersDayBoundary();
    query = options.bucket === "today"
      ? query.where((o: any) => o.createdAt.gte(boundary))
      : query.where((o: any) => o.createdAt.lt(boundary));
  }
  if (options.commercialId !== undefined) {
    query = query.where((o: any) => o.commercialId.eq(options.commercialId!));
  }
  if (options.preparedById !== undefined) {
    query = query.where((o: any) => o.preparedById.eq(options.preparedById!));
  }
  if (options.status) {
    query = query.where((o: any) => o.status.eq(options.status!));
  }
  if (options.wilaya) {
    const wilayaTerm = options.wilaya.trim();
    if (wilayaTerm) {
      query = query.where((o: any) => o.wilaya.ilike(`%${wilayaTerm}%`));
    }
  }
  if (options.search) {
    const term = options.search.trim();
    if (term) {
      query = query.where((o: any) =>
        or(
          o.customerName.ilike(`%${term}%`),
          o.customerPhone.ilike(`%${term}%`),
          o.notes.ilike(`%${term}%`)
        )
      );
    }
  }
  if (options.from) {
    const start = new Date(`${options.from}T00:00:00.000Z`);
    query = query.where((o: any) => o.createdAt.gte(start));
  }
  if (options.to) {
    const end = new Date(`${options.to}T23:59:59.999Z`);
    query = query.where((o: any) => o.createdAt.lte(end));
  }
  return query;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export async function listOrders(options: ListOrdersOptions = {}) {
  const limit =
    options.limit && options.limit > 0 ? Math.min(options.limit, 100) : 25;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let query = withOrderIncludes(db.orm.public.Order, options.includeExchanges ?? false).orderBy((o: any) =>
    o.createdAt.desc()
  );
  query = applyOrderFilters(query, options);

  if (options.cursor) {
    query = query.cursor({ id: options.cursor });
  }

  const rows = await query.limit(limit + 1).all();
  const hasNextPage = rows.length > limit;
  const orders = rows.slice(0, limit).map((row: OrderRow) => toSafeOrder(row));

  return {
    data: orders,
    nextCursor: hasNextPage ? orders.at(-1)?.id ?? null : null,
  };
}

const EXPORT_ROW_LIMIT = 10000;

/**
 * Returns every order matching the same filters as `listOrders`, without
 * pagination, for spreadsheet export.
 */
export async function listOrdersForExport(
  options: ListOrdersOptions = {}
): Promise<SafeOrder[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let query = withOrderIncludes(db.orm.public.Order).orderBy((o: any) =>
    o.createdAt.desc()
  );
  query = applyOrderFilters(query, options);

  const rows = await query.limit(EXPORT_ROW_LIMIT).all();
  return rows.map((row: OrderRow) => toSafeOrder(row));
}

export async function getOrderById(id: number): Promise<SafeOrder | null> {
  const order = await withOrderIncludes(db.orm.public.Order.where({ id }), true).first();
  return order ? toSafeOrder(order as OrderRow) : null;
}

export type TransitionResult =
  | { ok: true; order: SafeOrder }
  | { ok: false; reason: "not_found" | "conflict" | "forbidden" };

type Actor = { id: number; role: UserRole };

async function reloadOrder(id: number, client: NotificationDbClient = db): Promise<SafeOrder> {
  const order = await withOrderIncludes(client.orm.public.Order.where({ id })).first();
  return toSafeOrder(order as OrderRow);
}

async function recordHistory(
  orderId: number,
  actorId: number,
  previousStatus: SafeOrder["status"],
  nextStatus: SafeOrder["status"],
  client: NotificationDbClient = db
) {
  await client.orm.public.OrderStatusHistory.create({
    orderId,
    actorId,
    previousStatus,
    nextStatus,
  });
}

async function emitOrderStatusChangedNotification(
  tx: NotificationDbClient,
  params: {
    orderId: number;
    commercialId: number;
    actorId: number;
    previousStatus: SafeOrder["status"];
    nextStatus: SafeOrder["status"];
    isExchange?: boolean;
  }
): Promise<SafeNotification | null> {
  return notifyOrderCommercial(tx, {
    commercialId: params.commercialId,
    actorId: params.actorId,
    orderId: params.orderId,
    type: "ORDER_STATUS_CHANGED",
    ...buildOrderStatusChangedContent({
      orderId: params.orderId,
      previousStatus: params.previousStatus,
      nextStatus: params.nextStatus,
      isExchange: params.isExchange,
    }),
  });
}

async function dispatchCommittedNotifications(
  notifications: readonly (SafeNotification | null | undefined)[]
) {
  const valid = notifications.filter((item): item is SafeNotification => item != null);
  if (valid.length > 0) {
    await dispatchExternalNotificationChannels(valid);
  }
}

export async function confirmOrder(
  orderId: number,
  actor: Actor,
  notes?: string
): Promise<TransitionResult> {
  if (actor.role !== "SUPERADMIN" && actor.role !== "ORDER_MANAGER") {
    return { ok: false, reason: "forbidden" };
  }
  const parsedNotes = notes === undefined ? undefined : notesSchema.parse(notes);
  const notesToSave = parsedNotes === "" ? undefined : parsedNotes;

  const txOutcome = await db.transaction(async (tx) => {
    const existing = await tx.orm.public.Order.first({ id: orderId });
    if (!existing) {
      return {
        result: { ok: false as const, reason: "not_found" as const },
        notifications: [] as (SafeNotification | null)[],
      };
    }
    const count = await tx.orm.public.Order.where({ id: orderId })
      .where((o) => o.status.eq("PENDING"))
      .updateAndCount({ status: "CONFIRMED", ...(notesToSave !== undefined ? { notes: notesToSave } : {}) });
    if (count === 0) {
      return {
        result: { ok: false as const, reason: "conflict" as const },
        notifications: [] as (SafeNotification | null)[],
      };
    }
    await recordHistory(orderId, actor.id, "PENDING", "CONFIRMED", tx);
    const notif = await emitOrderStatusChangedNotification(tx, {
      orderId,
      commercialId: existing.commercialId,
      actorId: actor.id,
      previousStatus: "PENDING",
      nextStatus: "CONFIRMED",
    });
    const order = await reloadOrder(orderId, tx);
    return { result: { ok: true as const, order }, notifications: [notif] };
  });

  if (txOutcome.result.ok) {
    await dispatchCommittedNotifications(txOutcome.notifications);
  }
  return txOutcome.result;
}

export async function editNotes(
  orderId: number,
  actor: Actor,
  notes: string
): Promise<TransitionResult> {
  if (actor.role !== "SUPERADMIN" && actor.role !== "ORDER_MANAGER") {
    return { ok: false, reason: "forbidden" };
  }
  const parsedNotes = notesSchema.parse(notes) || null;
  const existing = await db.orm.public.Order.first({ id: orderId });
  if (!existing) return { ok: false, reason: "not_found" };
  if (existing.status === "CANCELLED") return { ok: false, reason: "conflict" };
  const count = await db.orm.public.Order.where({ id: orderId })
    .where((o) => o.status.neq("CANCELLED"))
    .updateAndCount({ notes: parsedNotes });
  if (count === 0) return { ok: false, reason: "conflict" };
  return { ok: true, order: await reloadOrder(orderId) };
}

/**
 * Transition CONFIRMED → PREPARING and assign the preparer.
 * Managers (SUPERADMIN, ORDER_MANAGER, STOCK_MANAGER) may claim any order;
 * the actorId is recorded as the preparer.
 */
export async function claimOrder(
  orderId: number,
  actorId: number
): Promise<TransitionResult> {
  const txOutcome = await db.transaction(async (tx) => {
    const existing = await tx.orm.public.Order.first({ id: orderId });
    if (!existing) {
      return {
        result: { ok: false as const, reason: "not_found" as const },
        notifications: [] as (SafeNotification | null)[],
      };
    }

    const count = await tx.orm.public.Order.where({ id: orderId })
      .where((o) => o.status.eq("CONFIRMED"))
      .updateAndCount({ status: "PREPARING", preparedById: actorId });

    if (count === 0) {
      return {
        result: { ok: false as const, reason: "conflict" as const },
        notifications: [] as (SafeNotification | null)[],
      };
    }
    await recordHistory(orderId, actorId, "CONFIRMED", "PREPARING", tx);
    const notif = await emitOrderStatusChangedNotification(tx, {
      orderId,
      commercialId: existing.commercialId,
      actorId,
      previousStatus: "CONFIRMED",
      nextStatus: "PREPARING",
    });
    const order = await reloadOrder(orderId, tx);
    return { result: { ok: true as const, order }, notifications: [notif] };
  });

  if (txOutcome.result.ok) {
    await dispatchCommittedNotifications(txOutcome.notifications);
  }
  return txOutcome.result;
}

/**
 * Transition PREPARING → READY.
 * Only the assigned preparer (preparedById) may mark the order ready.
 */
export async function markOrderReady(
  orderId: number,
  actorId: number
): Promise<TransitionResult> {
  const txOutcome = await db.transaction(async (tx) => {
    const existing = await tx.orm.public.Order.first({ id: orderId });
    if (!existing) {
      return {
        result: { ok: false as const, reason: "not_found" as const },
        notifications: [] as (SafeNotification | null)[],
      };
    }
    if (existing.preparedById !== actorId) {
      return {
        result: { ok: false as const, reason: "forbidden" as const },
        notifications: [] as (SafeNotification | null)[],
      };
    }
    const count = await tx.orm.public.Order.where({ id: orderId })
      .where((o) => o.status.eq("PREPARING"))
      .updateAndCount({ status: "READY" });

    if (count === 0) {
      return {
        result: { ok: false as const, reason: "conflict" as const },
        notifications: [] as (SafeNotification | null)[],
      };
    }
    await recordHistory(orderId, actorId, "PREPARING", "READY", tx);
    const notif = await emitOrderStatusChangedNotification(tx, {
      orderId,
      commercialId: existing.commercialId,
      actorId,
      previousStatus: "PREPARING",
      nextStatus: "READY",
    });
    const order = await reloadOrder(orderId, tx);
    return { result: { ok: true as const, order }, notifications: [notif] };
  });

  if (txOutcome.result.ok) {
    await dispatchCommittedNotifications(txOutcome.notifications);
  }
  return txOutcome.result;
}

/**
 * Cancel any non-terminal order. Managers may cancel every order; commercials
 * may cancel only orders they own. Stock is released only before shipment.
 */
export async function cancelOrder(
  orderId: number,
  actor: Actor
): Promise<TransitionResult> {
  const txOutcome = await db.transaction(async (tx) => {
    const existing = await tx.orm.public.Order.first({ id: orderId });
    if (!existing) {
      return {
        result: { ok: false as const, reason: "not_found" as const },
        notifications: [] as (SafeNotification | null)[],
      };
    }
    if (!CANCELLABLE_STATUSES.includes(existing.status)) {
      return {
        result: { ok: false as const, reason: "conflict" as const },
        notifications: [] as (SafeNotification | null)[],
      };
    }

    const isManager = canCancelOrders({ id: actor.id, name: "", username: "", role: actor.role });
    if (!isManager && (actor.role !== "COMMERCIAL" || existing.commercialId !== actor.id)) {
      return {
        result: { ok: false as const, reason: "forbidden" as const },
        notifications: [] as (SafeNotification | null)[],
      };
    }

    const count = await tx.orm.public.Order.where({ id: orderId })
      .where((o) => o.status.eq(existing.status))
      .updateAndCount({ status: "CANCELLED" });
    if (count === 0) {
      return {
        result: { ok: false as const, reason: "conflict" as const },
        notifications: [] as (SafeNotification | null)[],
      };
    }

    if (["PENDING", "CONFIRMED", "PREPARING", "READY"].includes(existing.status)) {
      const items = await tx.orm.public.OrderItem.where({ orderId }).all();
      for (const item of items) {
        await tx.execute(tx.raw.sql`
          UPDATE "public"."Product"
          SET "stockQuantity" = "stockQuantity" + ${item.quantity},
              "isAvailable" = CASE WHEN "stockQuantity" = 0 THEN true ELSE "isAvailable" END
          WHERE "id" = ${item.productId} AND "archivedAt" IS NULL
        `.affectedCount().build());
      }
    }

    await recordHistory(orderId, actor.id, existing.status, "CANCELLED", tx);

    let notifications: (SafeNotification | null)[] = [];
    if (actor.role === "COMMERCIAL") {
      const commercialUser = await tx.orm.public.User.first({ id: actor.id });
      const commercialName = commercialUser?.name ?? "Commercial";
      notifications = await notifyActiveSuperadmins(tx, {
        actorId: actor.id,
        orderId,
        type: "ORDER_CANCELLED",
        ...buildOrderCancelledByCommercialContent({
          orderId,
          commercialName,
          previousStatus: existing.status,
          nextStatus: "CANCELLED",
        }),
      });
    } else {
      const notif = await emitOrderStatusChangedNotification(tx, {
        orderId,
        commercialId: existing.commercialId,
        actorId: actor.id,
        previousStatus: existing.status,
        nextStatus: "CANCELLED",
      });
      notifications = [notif];
    }

    const order = await reloadOrder(orderId, tx);
    return { result: { ok: true as const, order }, notifications };
  });

  if (txOutcome.result.ok) {
    await dispatchCommittedNotifications(txOutcome.notifications);
  }
  return txOutcome.result;
}

class ExchangeStockConflict extends Error {}

type ExchangeResult =
  | { ok: true; order: SafeOrder }
  | { ok: false; reason: "not_found" | "conflict" | "forbidden" | "unavailable_products"; productIds?: number[] };

/**
 * Replaces returned quantities on an already shipped/delivered order while
 * retaining its identity, owner, and original creation date. All inventory,
 * item, status, and audit mutations commit together.
 */
export async function exchangeOrder(
  orderId: number,
  actor: Actor,
  input: ExchangeOrderInput
): Promise<ExchangeResult> {
  const parsed = exchangeOrderSchema.parse(input);
  if (!canExchangeOrders({ id: actor.id, name: "", username: "", role: actor.role })) {
    return { ok: false, reason: "forbidden" };
  }

  try {
    const txOutcome = await db.transaction(async (tx) => {
      const existing = await withOrderIncludes(tx.orm.public.Order.where({ id: orderId })).first();
      if (!existing) {
        return {
          result: { ok: false as const, reason: "not_found" as const },
          notifications: [] as (SafeNotification | null)[],
        };
      }
      const order = existing as OrderRow;
      if (order.status !== "SHIPPED" && order.status !== "DELIVERED") {
        return {
          result: { ok: false as const, reason: "conflict" as const },
          notifications: [] as (SafeNotification | null)[],
        };
      }

      const currentItems = order.items.map(toSafeOrderItem);
      const currentByProductId = new Map(currentItems.map((item) => [item.productId, item]));
      for (const returned of parsed.returnedItems) {
        const current = currentByProductId.get(returned.productId);
        if (!current || returned.quantity > current.quantity) {
          return {
            result: { ok: false as const, reason: "conflict" as const },
            notifications: [] as (SafeNotification | null)[],
          };
        }
      }

      const replacementProductIds = parsed.replacementItems.map((item) => item.productId);
      const products = replacementProductIds.length > 0
        ? await tx.orm.public.Product.where((p) => p.id.in(replacementProductIds)).all()
        : [];
      const productsById = new Map(products.map((product) => [product.id, product]));
      const unavailable = parsed.replacementItems
        .filter((item) => {
          const product = productsById.get(item.productId);
          return !product || product.archivedAt !== null || !product.isAvailable || product.stockQuantity < item.quantity;
        })
        .map((item) => item.productId);
      if (unavailable.length > 0) {
        return {
          result: { ok: false as const, reason: "unavailable_products" as const, productIds: unavailable },
          notifications: [] as (SafeNotification | null)[],
        };
      }

      const returnedByProductId = new Map(parsed.returnedItems.map((item) => [item.productId, item]));
      const nextByProductId = new Map<number, SafeOrderItem>();
      for (const current of currentItems) {
        const returned = returnedByProductId.get(current.productId);
        const quantity = current.quantity - (returned?.quantity ?? 0);
        if (quantity > 0) nextByProductId.set(current.productId, { ...current, quantity });
      }

      const replacementSnapshots: SafeOrderItem[] = [];
      for (const replacement of parsed.replacementItems) {
        const product = productsById.get(replacement.productId)!;
        const retained = nextByProductId.get(product.id);
        if (retained) {
          // The schema permits one line per product. Preserve the retained line's
          // snapshot and accumulate a replacement of the same product into it.
          retained.quantity += replacement.quantity;
          replacementSnapshots.push({ ...retained, quantity: replacement.quantity });
        } else {
          const snapshot: SafeOrderItem = {
            id: 0,
            productId: product.id,
            productReference: product.reference,
            productName: product.name,
            quantity: replacement.quantity,
            unitPrice: product.price,
          };
          nextByProductId.set(product.id, snapshot);
          replacementSnapshots.push({ ...snapshot });
        }
      }

      const nextItems = [...nextByProductId.values()];
      const subtotalCentimes = nextItems.reduce(
        (sum, item) => sum + Math.round(Number(item.unitPrice) * 100) * item.quantity,
        0
      );
      const subtotal = subtotalCentimes / 100;
      let reductionAmount = 0;
      if (order.reductionType === "PERCENTAGE" && order.reductionValue !== null) {
        reductionAmount = Math.round(subtotalCentimes * (Math.min(100, Math.max(0, Number(order.reductionValue))) / 100)) / 100;
      } else if (order.reductionType === "FIXED" && order.reductionValue !== null) {
        reductionAmount = Math.min(subtotal, Math.max(0, Number(order.reductionValue)));
      }
      reductionAmount = Math.min(subtotal, Math.max(0, reductionAmount));
      const totalAmount = Math.max(0, subtotal - reductionAmount);

      for (const replacement of parsed.replacementItems) {
        const result = await tx.execute(tx.raw.sql`
          UPDATE "public"."Product"
          SET "stockQuantity" = "stockQuantity" - ${replacement.quantity},
              "isAvailable" = CASE WHEN "stockQuantity" - ${replacement.quantity} = 0 THEN false ELSE "isAvailable" END
          WHERE "id" = ${replacement.productId}
            AND "archivedAt" IS NULL
            AND "isAvailable" = true
            AND "stockQuantity" >= ${replacement.quantity}
        `.affectedCount().build());
        if (result.affectedRows !== 1) throw new ExchangeStockConflict();
      }

      for (const returned of parsed.returnedItems) {
        if (returned.sellableQuantity === 0) continue;
        await tx.execute(tx.raw.sql`
          UPDATE "public"."Product"
          SET "stockQuantity" = "stockQuantity" + ${returned.sellableQuantity},
              "isAvailable" = CASE WHEN "stockQuantity" = 0 THEN true ELSE "isAvailable" END
          WHERE "id" = ${returned.productId} AND "archivedAt" IS NULL
        `.affectedCount().build());
      }

      const statusUpdated = await tx.orm.public.Order.where({ id: orderId })
        .where((candidate) => candidate.status.eq(order.status))
        .updateAndCount({
          status: "PENDING",
          preparedById: null,
          subtotalAmount: subtotal.toFixed(2),
          reductionAmount: reductionAmount.toFixed(2),
          totalAmount: totalAmount.toFixed(2),
        });
      if (statusUpdated === 0) throw new ExchangeStockConflict();

      await tx.orm.public.OrderItem.where({ orderId }).delete();
      for (const item of nextItems) {
        await tx.orm.public.OrderItem.create({
          orderId,
          productId: item.productId,
          productReference: item.productReference,
          productName: item.productName,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
        });
      }

      const returnedSnapshots: SafeOrderExchangeReturn[] = parsed.returnedItems.map((returned) => {
        const current = currentByProductId.get(returned.productId)!;
        return {
          ...current,
          quantity: returned.quantity,
          returnedQuantity: returned.quantity,
          sellableQuantity: returned.sellableQuantity,
        };
      });
      const serializeItems = (items: SafeOrderItem[]) => JSON.stringify(items.map((item) => ({
        productId: item.productId,
        productReference: item.productReference,
        productName: item.productName,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
      })));
      await tx.orm.public.OrderExchange.create({
        orderId,
        actorId: actor.id,
        previousStatus: order.status,
        nextStatus: "PENDING",
        previousItems: serializeItems(currentItems),
        newItems: serializeItems(nextItems),
        returnedItems: JSON.stringify(returnedSnapshots.map((item) => ({
          productId: item.productId,
          productReference: item.productReference,
          productName: item.productName,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          returnedQuantity: item.returnedQuantity,
          sellableQuantity: item.sellableQuantity,
        }))),
        replacementItems: serializeItems(replacementSnapshots),
        previousTotalAmount: order.totalAmount,
        newTotalAmount: totalAmount.toFixed(2),
      });
      await recordHistory(orderId, actor.id, order.status, "PENDING", tx);

      const notif = await emitOrderStatusChangedNotification(tx, {
        orderId,
        commercialId: order.commercialId,
        actorId: actor.id,
        previousStatus: order.status,
        nextStatus: "PENDING",
        isExchange: true,
      });

      const updated = await withOrderIncludes(tx.orm.public.Order.where({ id: orderId }), true).first();
      return {
        result: { ok: true as const, order: toSafeOrder(updated as OrderRow) },
        notifications: [notif],
      };
    });

    if (txOutcome.result.ok) {
      await dispatchCommittedNotifications(txOutcome.notifications);
    }
    return txOutcome.result;
  } catch (error) {
    if (error instanceof ExchangeStockConflict) return { ok: false, reason: "conflict" };
    throw error;
  }
}

export async function shipOrder(orderId: number, actorId?: number): Promise<TransitionResult> {
  const txOutcome = await db.transaction(async (tx) => {
    const existing = await tx.orm.public.Order.first({ id: orderId });
    if (!existing) {
      return {
        result: { ok: false as const, reason: "not_found" as const },
        notifications: [] as (SafeNotification | null)[],
      };
    }

    const count = await tx.orm.public.Order.where({ id: orderId })
      .where((o) => o.status.eq("READY"))
      .updateAndCount({ status: "SHIPPED" });

    if (count === 0) {
      return {
        result: { ok: false as const, reason: "conflict" as const },
        notifications: [] as (SafeNotification | null)[],
      };
    }

    const notifications: (SafeNotification | null)[] = [];
    if (actorId !== undefined) {
      await recordHistory(orderId, actorId, "READY", "SHIPPED", tx);
      const notif = await emitOrderStatusChangedNotification(tx, {
        orderId,
        commercialId: existing.commercialId,
        actorId,
        previousStatus: "READY",
        nextStatus: "SHIPPED",
      });
      notifications.push(notif);
    }
    const order = await reloadOrder(orderId, tx);
    return { result: { ok: true as const, order }, notifications };
  });

  if (txOutcome.result.ok) {
    await dispatchCommittedNotifications(txOutcome.notifications);
  }
  return txOutcome.result;
}

export async function shipAllReadyOrders(actorId?: number): Promise<{
  shippedIds: number[];
  count: number;
}> {
  const txOutcome = await db.transaction(async (tx) => {
    const ready = await tx.orm.public.Order.where({ status: "READY" }).all();
    if (ready.length === 0) {
      return {
        result: { shippedIds: [] as number[], count: 0 },
        notifications: [] as (SafeNotification | null)[],
      };
    }

    const shippedIds: number[] = [];
    const notifications: (SafeNotification | null)[] = [];
    for (const order of ready) {
      const count = await tx.orm.public.Order.where({ id: order.id })
        .where((o) => o.status.eq("READY"))
        .updateAndCount({ status: "SHIPPED" });
      if (count === 1) {
        shippedIds.push(order.id);
        if (actorId !== undefined) {
          await recordHistory(order.id, actorId, "READY", "SHIPPED", tx);
          const notif = await emitOrderStatusChangedNotification(tx, {
            orderId: order.id,
            commercialId: order.commercialId,
            actorId,
            previousStatus: "READY",
            nextStatus: "SHIPPED",
          });
          notifications.push(notif);
        }
      }
    }

    return {
      result: { shippedIds, count: shippedIds.length },
      notifications,
    };
  });

  await dispatchCommittedNotifications(txOutcome.notifications);
  return txOutcome.result;
}

// ---------------------------------------------------------------------------
// Post-shipment carrier return workflow
// ---------------------------------------------------------------------------

export type CancelAfterShipmentResult =
  | { ok: true; order: SafeOrder }
  | { ok: false; reason: "not_found" | "conflict" | "forbidden" };

/**
 * Transition SHIPPED → CANCELLED_AFTER_SHIPMENT.
 * Records that the client cancelled or refused the parcel after dispatch.
 * Does NOT release stock — the parcel is still in transit.
 * Same actor rules as cancelOrder: managers or the owning commercial.
 */
export async function cancelAfterShipment(
  orderId: number,
  actor: Actor
): Promise<CancelAfterShipmentResult> {
  const txOutcome = await db.transaction(async (tx) => {
    const existing = await tx.orm.public.Order.first({ id: orderId });
    if (!existing) {
      return {
        result: { ok: false as const, reason: "not_found" as const },
        notifications: [] as (SafeNotification | null)[],
      };
    }
    if (existing.status !== "SHIPPED") {
      return {
        result: { ok: false as const, reason: "conflict" as const },
        notifications: [] as (SafeNotification | null)[],
      };
    }

    const isManager = canCancelOrders({ id: actor.id, name: "", username: "", role: actor.role });
    if (!isManager && (actor.role !== "COMMERCIAL" || existing.commercialId !== actor.id)) {
      return {
        result: { ok: false as const, reason: "forbidden" as const },
        notifications: [] as (SafeNotification | null)[],
      };
    }

    const count = await tx.orm.public.Order.where({ id: orderId })
      .where((o) => o.status.eq("SHIPPED"))
      .updateAndCount({ status: "CANCELLED_AFTER_SHIPMENT" });
    if (count === 0) {
      return {
        result: { ok: false as const, reason: "conflict" as const },
        notifications: [] as (SafeNotification | null)[],
      };
    }

    await recordHistory(orderId, actor.id, "SHIPPED", "CANCELLED_AFTER_SHIPMENT", tx);

    let notifications: (SafeNotification | null)[] = [];
    if (actor.role === "COMMERCIAL") {
      const commercialUser = await tx.orm.public.User.first({ id: actor.id });
      const commercialName = commercialUser?.name ?? "Commercial";
      notifications = await notifyActiveSuperadmins(tx, {
        actorId: actor.id,
        orderId,
        type: "ORDER_CANCELLED",
        ...buildOrderCancelledByCommercialContent({
          orderId,
          commercialName,
          previousStatus: "SHIPPED",
          nextStatus: "CANCELLED_AFTER_SHIPMENT",
        }),
      });
    } else {
      const notif = await emitOrderStatusChangedNotification(tx, {
        orderId,
        commercialId: existing.commercialId,
        actorId: actor.id,
        previousStatus: "SHIPPED",
        nextStatus: "CANCELLED_AFTER_SHIPMENT",
      });
      notifications = [notif];
    }

    const order = await reloadOrder(orderId, tx);
    return { result: { ok: true as const, order }, notifications };
  });

  if (txOutcome.result.ok) {
    await dispatchCommittedNotifications(txOutcome.notifications);
  }
  return txOutcome.result;
}

export type ReceiveReturnResult =
  | { ok: true; order: SafeOrder }
  | { ok: false; reason: "not_found" | "conflict" | "forbidden" | "invalid_quantities" };

/**
 * Transition CANCELLED_AFTER_SHIPMENT → RETURNED.
 * Receives and inspects the carrier-returned parcel. Restocks only sellable
 * units; never touches archived products. Creates an audit receipt record.
 * Managers only (SUPERADMIN, ORDER_MANAGER, STOCK_MANAGER).
 */
export async function receiveReturn(
  orderId: number,
  actor: Actor,
  input: ReceiveReturnInput
): Promise<ReceiveReturnResult> {
  const parsed = receiveReturnSchema.parse(input);

  if (!canReceiveReturn({ id: actor.id, name: "", username: "", role: actor.role })) {
    return { ok: false, reason: "forbidden" };
  }

  const txOutcome = await db.transaction(async (tx) => {
    const existing = await tx.orm.public.Order.first({ id: orderId });
    if (!existing) {
      return {
        result: { ok: false as const, reason: "not_found" as const },
        notifications: [] as (SafeNotification | null)[],
      };
    }
    if (existing.status !== "CANCELLED_AFTER_SHIPMENT") {
      return {
        result: { ok: false as const, reason: "conflict" as const },
        notifications: [] as (SafeNotification | null)[],
      };
    }

    // Validate returned quantities against stored order lines
    const orderItems = await tx.orm.public.OrderItem.where({ orderId }).all();
    const quantityByProductId = new Map(orderItems.map((item) => [item.productId, item.quantity]));
    for (const item of parsed.returnedItems) {
      const orderedQty = quantityByProductId.get(item.productId);
      if (orderedQty === undefined || item.returnedQuantity > orderedQty) {
        return {
          result: { ok: false as const, reason: "invalid_quantities" as const },
          notifications: [] as (SafeNotification | null)[],
        };
      }
    }

    // Guard against concurrent duplicate receipt with a conditional update
    const count = await tx.orm.public.Order.where({ id: orderId })
      .where((o) => o.status.eq("CANCELLED_AFTER_SHIPMENT"))
      .updateAndCount({ status: "RETURNED" });
    if (count === 0) {
      return {
        result: { ok: false as const, reason: "conflict" as const },
        notifications: [] as (SafeNotification | null)[],
      };
    }

    // Restock sellable units (non-archived products only, once)
    for (const item of parsed.returnedItems) {
      if (item.sellableQuantity === 0) continue;
      await tx.execute(tx.raw.sql`
        UPDATE "public"."Product"
        SET "stockQuantity" = "stockQuantity" + ${item.sellableQuantity},
            "isAvailable" = CASE WHEN "stockQuantity" = 0 THEN true ELSE "isAvailable" END
        WHERE "id" = ${item.productId} AND "archivedAt" IS NULL
      `.affectedCount().build());
    }

    // Build snapshot for the receipt record
    const receiptItems: SafeCarrierReturnItem[] = parsed.returnedItems.map((item) => {
      const orderItem = orderItems.find((oi) => oi.productId === item.productId)!;
      return {
        productId: item.productId,
        productReference: orderItem.productReference,
        productName: orderItem.productName,
        returnedQuantity: item.returnedQuantity,
        sellableQuantity: item.sellableQuantity,
      };
    });

    await tx.orm.public.OrderCarrierReturn.create({
      orderId,
      actorId: actor.id,
      returnedItems: JSON.stringify(receiptItems),
      notes: parsed.notes ?? null,
    });

    await recordHistory(orderId, actor.id, "CANCELLED_AFTER_SHIPMENT", "RETURNED", tx);

    const notif = await emitOrderStatusChangedNotification(tx, {
      orderId,
      commercialId: existing.commercialId,
      actorId: actor.id,
      previousStatus: "CANCELLED_AFTER_SHIPMENT",
      nextStatus: "RETURNED",
    });

    const order = await withOrderIncludes(tx.orm.public.Order.where({ id: orderId }), true).first();
    return {
      result: { ok: true as const, order: toSafeOrder(order as OrderRow) },
      notifications: [notif],
    };
  });

  if (txOutcome.result.ok) {
    await dispatchCommittedNotifications(txOutcome.notifications);
  }
  return txOutcome.result;
}
