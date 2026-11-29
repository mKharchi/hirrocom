import { or } from "@prisma/orm-postgres/orm-client";
import { db } from "@/prisma/db";
import type { SafeOrder, SafeOrderItem, SafeOrderUser } from "./types";
import { createOrderSchema, type CreateOrderInput } from "./validation";
import { AuthorizationError, type SafeUser, type UserRole } from "@/lib/auth/types";
import { canCancelOrders } from "@/lib/auth/permissions";
import { getAlgiersDayBoundary } from "./date";
import { bonNumberSchema } from "./validation";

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
  bonNumber: string | null;
  items: {
    id: number;
    productId: number;
    productReference: number;
    productName: string;
    quantity: number;
    unitPrice: string;
  }[];
  createdAt: Date;
  updatedAt: Date;
};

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
    bonNumber: order.bonNumber,
    items: order.items.map(
      (item): SafeOrderItem => ({
        id: item.id,
        productId: item.productId,
        productReference: item.productReference,
        productName: item.productName,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
      })
    ),
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

// Narrow query helpers duplicate the same include shape on every read.
// Using `any` for the fluent chain here keeps call sites simple; the
// return value is always cast back to OrderRow through toSafeOrder.
/* eslint-disable @typescript-eslint/no-explicit-any */
function withOrderIncludes(query: any) {
  return query
    .include("commercial", (c: any) => c.select("id", "name", "username", "archivedUsername"))
    .include("preparedBy", (c: any) => c.select("id", "name", "username", "archivedUsername"))
    .include("items", (i: any) =>
      i.select("id", "productId", "productReference", "productName", "quantity", "unitPrice")
    );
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
  options: { confirmDirectly?: boolean } = {}
): Promise<CreateOrderResult> {
  const parsed = createOrderSchema.parse(input);
  const bonNumber = parsed.bonNumber ?? null;

  return db.transaction(async (tx) => {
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
        ok: false as const,
        reason: "unavailable_products" as const,
        productIds: unavailable.map((item) => item.productId),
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
        return { ok: false as const, reason: "unavailable_products" as const, productIds: [item.productId] };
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
      status: options.confirmDirectly && bonNumber ? "CONFIRMED" : "PENDING",
      bonNumber,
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

    return { ok: true as const, order: toSafeOrder(full as OrderRow) };
  });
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
          o.bonNumber.ilike(`%${term}%`)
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
  let query = withOrderIncludes(db.orm.public.Order).orderBy((o: any) =>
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
  const order = await withOrderIncludes(db.orm.public.Order.where({ id })).first();
  return order ? toSafeOrder(order as OrderRow) : null;
}

export type TransitionResult =
  | { ok: true; order: SafeOrder }
  | { ok: false; reason: "not_found" | "conflict" | "forbidden" };

type Actor = { id: number; role: UserRole };

async function reloadOrder(id: number): Promise<SafeOrder> {
  const order = await withOrderIncludes(db.orm.public.Order.where({ id })).first();
  return toSafeOrder(order as OrderRow);
}

async function recordHistory(
  orderId: number,
  actorId: number,
  previousStatus: SafeOrder["status"],
  nextStatus: SafeOrder["status"]
) {
  await db.orm.public.OrderStatusHistory.create({
    orderId,
    actorId,
    previousStatus,
    nextStatus,
  });
}

export async function confirmOrder(
  orderId: number,
  actor: Actor,
  bonNumber: string
): Promise<TransitionResult> {
  if (actor.role !== "SUPERADMIN" && actor.role !== "ORDER_MANAGER") {
    return { ok: false, reason: "forbidden" };
  }
  const parsedBonNumber = bonNumberSchema.parse(bonNumber);

  return db.transaction(async (tx) => {
    const existing = await tx.orm.public.Order.first({ id: orderId });
    if (!existing) return { ok: false as const, reason: "not_found" as const };
    const count = await tx.orm.public.Order.where({ id: orderId })
      .where((o) => o.status.eq("PENDING"))
      .updateAndCount({ status: "CONFIRMED", bonNumber: parsedBonNumber });
    if (count === 0) return { ok: false as const, reason: "conflict" as const };
    await tx.orm.public.OrderStatusHistory.create({
      orderId,
      actorId: actor.id,
      previousStatus: "PENDING",
      nextStatus: "CONFIRMED",
    });
    const order = await withOrderIncludes(tx.orm.public.Order.where({ id: orderId })).first();
    return { ok: true as const, order: toSafeOrder(order as OrderRow) };
  });
}

export async function editBonNumber(
  orderId: number,
  actor: Actor,
  bonNumber: string
): Promise<TransitionResult> {
  if (actor.role !== "SUPERADMIN" && actor.role !== "ORDER_MANAGER") {
    return { ok: false, reason: "forbidden" };
  }
  const parsedBonNumber = bonNumberSchema.parse(bonNumber);
  const existing = await db.orm.public.Order.first({ id: orderId });
  if (!existing) return { ok: false, reason: "not_found" };
  if (existing.status === "CANCELLED") return { ok: false, reason: "conflict" };
  const count = await db.orm.public.Order.where({ id: orderId })
    .where((o) => o.status.neq("CANCELLED"))
    .updateAndCount({ bonNumber: parsedBonNumber });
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
  const existing = await db.orm.public.Order.first({ id: orderId });
  if (!existing) return { ok: false, reason: "not_found" };

  const count = await db.orm.public.Order.where({ id: orderId })
    .where((o) => o.status.eq("CONFIRMED"))
    .updateAndCount({ status: "PREPARING", preparedById: actorId });

  if (count === 0) return { ok: false, reason: "conflict" };
  await recordHistory(orderId, actorId, "CONFIRMED", "PREPARING");
  return { ok: true, order: await reloadOrder(orderId) };
}

/**
 * Transition PREPARING → READY.
 * Only the assigned preparer (preparedById) may mark the order ready.
 */
export async function markOrderReady(
  orderId: number,
  actorId: number
): Promise<TransitionResult> {
  const existing = await db.orm.public.Order.first({ id: orderId });
  if (!existing) return { ok: false, reason: "not_found" };
  if (existing.preparedById !== actorId) return { ok: false, reason: "forbidden" };
  const count = await db.orm.public.Order.where({ id: orderId })
    .where((o) => o.status.eq("PREPARING"))
    .updateAndCount({ status: "READY" });

  if (count === 0) return { ok: false, reason: "conflict" };
  await recordHistory(orderId, actorId, "PREPARING", "READY");
  return { ok: true, order: await reloadOrder(orderId) };
}

/**
 * Cancel an order. Managers (canCancelOrders) may cancel CONFIRMED, PREPARING, or READY.
 * Commercials may only cancel CONFIRMED orders they own.
 */
export async function cancelOrder(
  orderId: number,
  actor: Actor
): Promise<TransitionResult> {
  return db.transaction(async (tx) => {
    const existing = await tx.orm.public.Order.first({ id: orderId });
    if (!existing) return { ok: false as const, reason: "not_found" as const };
    const isManager = canCancelOrders({ id: actor.id, name: "", username: "", role: actor.role });
    if (!isManager) {
      if (actor.role !== "COMMERCIAL" || existing.commercialId !== actor.id || existing.status !== "CONFIRMED") {
        return { ok: false as const, reason: "forbidden" as const };
      }
    } else if (!(["CONFIRMED", "PREPARING", "READY"] as SafeOrder["status"][]).includes(existing.status)) {
      return { ok: false as const, reason: "conflict" as const };
    }
    const count = await tx.orm.public.Order.where({ id: orderId }).where((o) => o.status.eq(existing.status)).updateAndCount({ status: "CANCELLED" });
    if (count === 0) return { ok: false as const, reason: "conflict" as const };
    const items = await tx.orm.public.OrderItem.where({ orderId }).all();
    for (const item of items) {
      await tx.execute(tx.raw.sql`
        UPDATE "public"."Product"
        SET "stockQuantity" = "stockQuantity" + ${item.quantity},
            "isAvailable" = CASE WHEN "stockQuantity" = 0 THEN true ELSE "isAvailable" END
        WHERE "id" = ${item.productId} AND "archivedAt" IS NULL
      `.affectedCount().build());
    }
    await tx.orm.public.OrderStatusHistory.create({ orderId, actorId: actor.id, previousStatus: existing.status, nextStatus: "CANCELLED" });
    const order = await withOrderIncludes(tx.orm.public.Order.where({ id: orderId })).first();
    return { ok: true as const, order: toSafeOrder(order as OrderRow) };
  });
}

export async function shipOrder(orderId: number, actorId?: number): Promise<TransitionResult> {
  const existing = await db.orm.public.Order.first({ id: orderId });
  if (!existing) return { ok: false, reason: "not_found" };

  const count = await db.orm.public.Order.where({ id: orderId })
    .where((o) => o.status.eq("READY"))
    .updateAndCount({ status: "SHIPPED" });

  if (count === 0) return { ok: false, reason: "conflict" };
  if (actorId !== undefined) {
    await recordHistory(orderId, actorId, "READY", "SHIPPED");
  }
  return { ok: true, order: await reloadOrder(orderId) };
}

export async function shipAllReadyOrders(actorId?: number): Promise<{
  shippedIds: number[];
  count: number;
}> {
  return db.transaction(async (tx) => {
    const ready = await tx.orm.public.Order.where({ status: "READY" }).all();
    if (ready.length === 0) return { shippedIds: [] as number[], count: 0 };

    const shippedIds: number[] = [];
    for (const order of ready) {
      const count = await tx.orm.public.Order.where({ id: order.id })
        .where((o) => o.status.eq("READY"))
        .updateAndCount({ status: "SHIPPED" });
      if (count === 1) {
        shippedIds.push(order.id);
        if (actorId !== undefined) {
          await db.orm.public.OrderStatusHistory.create({
            orderId: order.id,
            actorId,
            previousStatus: "READY",
            nextStatus: "SHIPPED",
          });
        }
      }
    }

    return { shippedIds, count: shippedIds.length };
  });
}
