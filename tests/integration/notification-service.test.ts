import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "@/lib/auth/password";
import { deleteOrArchiveUser } from "@/lib/auth/service";
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/notifications/service";
import {
  cancelAfterShipment,
  cancelOrder,
  claimOrder,
  confirmOrder,
  createOrder,
  editNotes,
  exchangeOrder,
  markOrderReady,
  receiveReturn,
  shipAllReadyOrders,
  shipOrder,
} from "@/lib/orders/service";
import { db } from "@/prisma/db";

const PASSWORD = "un-mot-de-passe-solide";
let passwordHash: string;

async function cleanDatabase() {
  await db.orm.public.Notification.where((n) => n.id.gt(0)).deleteAll();
  await db.orm.public.Session.where((s) => s.id.gt(0)).deleteAll();
  await db.orm.public.AuthThrottle.where((t) => t.key.gt("")).deleteAll();
  await db.orm.public.OrderStatusHistory.where((h) => h.id.gt(0)).deleteAll();
  await db.orm.public.OrderExchange.where((e) => e.id.gt(0)).deleteAll();
  await db.orm.public.OrderCarrierReturn.where((r) => r.id.gt(0)).deleteAll();
  await db.orm.public.OrderItem.where((i) => i.id.gt(0)).deleteAll();
  await db.orm.public.Order.where((o) => o.id.gt(0)).deleteAll();
  await db.orm.public.Product.where((p) => p.id.gt(0)).deleteAll();
  await db.orm.public.User.where((u) => u.id.gt(0)).deleteAll();
}

async function createUser(
  role: "SUPERADMIN" | "PRODUCT_MANAGER" | "ORDER_MANAGER" | "STOCK_MANAGER" | "COMMERCIAL",
  username: string,
  name: string,
  isActive = true
) {
  return db.orm.public.User.create({
    name,
    username,
    passwordHash,
    role,
    isActive,
  });
}

async function createProduct(id: number, name: string, price: string, stockQuantity = 50) {
  return db.orm.public.Product.create({
    id,
    reference: id,
    name,
    price,
    isAvailable: stockQuantity > 0,
    stockQuantity,
  });
}

beforeAll(async () => {
  passwordHash = await hashPassword(PASSWORD);
});

beforeEach(cleanDatabase);

describe("notification triggers and persistence", () => {
  it("notifies active SUPERADMINs on commercial order creation, skips inactive superadmins, and excludes self-creation", async () => {
    const super1 = await createUser("SUPERADMIN", "sa1", "Super One", true);
    const super2 = await createUser("SUPERADMIN", "sa2", "Super Two", true);
    const inactiveSuper = await createUser("SUPERADMIN", "sa3", "Super Inactive", false);
    const commercial = await createUser("COMMERCIAL", "comm1", "Karim", true);
    const product = await createProduct(101, "Produit A", "1200.00", 10);

    // Commercial creates order -> both active SUPERADMINs notified, commercial NOT self-notified
    const commOrder = await createOrder(
      {
        items: [{ productId: product.id, quantity: 2 }],
        customerName: "Client 1",
        customerPhone: "0550112233",
        wilaya: "Alger",
        commune: "Hydra",
      },
      commercial.id,
      commercial.id
    );
    expect(commOrder.ok).toBe(true);

    const sa1List = await listNotifications(super1.id);
    const sa2List = await listNotifications(super2.id);
    const sa3List = await listNotifications(inactiveSuper.id);
    const commList = await listNotifications(commercial.id);

    expect(sa1List.data).toHaveLength(1);
    expect(sa1List.unreadCount).toBe(1);
    expect(sa1List.data[0].type).toBe("ORDER_CREATED");
    expect(sa2List.data).toHaveLength(1);
    expect(sa3List.data).toHaveLength(0);
    expect(commList.data).toHaveLength(0);

    // Super1 creates order for themselves -> Super2 notified, Super1 excluded
    const saOrder = await createOrder(
      {
        items: [{ productId: product.id, quantity: 1 }],
        customerName: "Client 2",
        customerPhone: "0550998877",
        wilaya: "Oran",
        commune: "Es Senia",
      },
      super1.id,
      super1.id
    );
    expect(saOrder.ok).toBe(true);

    expect((await listNotifications(super1.id)).unreadCount).toBe(1);
    expect((await listNotifications(super2.id)).unreadCount).toBe(2);
  });

  it("notifies both active SUPERADMINs (excluding actor) and assigned COMMERCIAL when a manager creates an order", async () => {
    const superadmin = await createUser("SUPERADMIN", "sa", "Super", true);
    const orderManager = await createUser("ORDER_MANAGER", "om", "Order Manager", true);
    const commercial = await createUser("COMMERCIAL", "comm", "Nora", true);
    const product = await createProduct(102, "Produit B", "500.00", 10);

    const res = await createOrder(
      {
        items: [{ productId: product.id, quantity: 1 }],
        customerName: "Client Manager",
        customerPhone: "0550223344",
        wilaya: "Blida",
        commune: "Blida",
      },
      commercial.id,
      orderManager.id
    );
    expect(res.ok).toBe(true);

    const saNotifs = await listNotifications(superadmin.id);
    const commNotifs = await listNotifications(commercial.id);
    const omNotifs = await listNotifications(orderManager.id);

    expect(saNotifs.data).toHaveLength(1);
    expect(saNotifs.data[0].type).toBe("ORDER_CREATED");
    expect(commNotifs.data).toHaveLength(1);
    expect(commNotifs.data[0].type).toBe("ORDER_CREATED");
    expect(commNotifs.data[0].title).toContain("attribuée");
    expect(omNotifs.data).toHaveLength(0);
  });

  it("does not emit phantom notifications when order creation fails due to insufficient stock", async () => {
    const superadmin = await createUser("SUPERADMIN", "sa", "Super", true);
    const commercial = await createUser("COMMERCIAL", "comm", "Nora", true);
    const product = await createProduct(103, "Rupture", "300.00", 1);

    const failed = await createOrder(
      {
        items: [{ productId: product.id, quantity: 5 }],
        customerName: "Client Fail",
        customerPhone: "0550001122",
        wilaya: "Alger",
        commune: "Alger",
      },
      commercial.id,
      commercial.id
    );
    expect(failed.ok).toBe(false);
    expect((await listNotifications(superadmin.id)).data).toHaveLength(0);
  });

  it("notifies owning COMMERCIAL on status progression and bulk ship, isolated from other commercials", async () => {
    const superadmin = await createUser("SUPERADMIN", "sa", "Super", true);
    const orderManager = await createUser("ORDER_MANAGER", "om", "OM", true);
    const stockManager = await createUser("STOCK_MANAGER", "sm", "SM", true);
    const commA = await createUser("COMMERCIAL", "comma", "Comm A", true);
    const commB = await createUser("COMMERCIAL", "commb", "Comm B", true);
    const product = await createProduct(104, "Café", "700.00", 50);

    const createdA = await createOrder(
      {
        items: [{ productId: product.id, quantity: 2 }],
        customerName: "Client A",
        customerPhone: "0550334455",
        wilaya: "Sétif",
        commune: "Sétif",
      },
      commA.id,
      commA.id
    );
    if (!createdA.ok) throw new Error("setup failed");
    const orderId = createdA.order.id;

    // Editing notes emits no notification
    await editNotes(orderId, { id: orderManager.id, role: "ORDER_MANAGER" }, "Note interne");
    expect((await listNotifications(commA.id)).data).toHaveLength(0);

    // PENDING -> CONFIRMED -> PREPARING -> READY -> SHIPPED
    await confirmOrder(orderId, { id: orderManager.id, role: "ORDER_MANAGER" });
    await claimOrder(orderId, stockManager.id);
    await markOrderReady(orderId, stockManager.id);
    await shipOrder(orderId, stockManager.id);

    // Stale conflict emits no extra notification
    const staleConfirm = await confirmOrder(orderId, { id: superadmin.id, role: "SUPERADMIN" });
    expect(staleConfirm.ok).toBe(false);

    const commANotifs = await listNotifications(commA.id);
    expect(commANotifs.data).toHaveLength(4);
    expect(commANotifs.data.every((n) => n.type === "ORDER_STATUS_CHANGED")).toBe(true);
    expect((await listNotifications(commB.id)).data).toHaveLength(0);

    // Bulk shipReady notifies owning commercial
    const createdA2 = await createOrder(
      {
        items: [{ productId: product.id, quantity: 1 }],
        customerName: "Client A2",
        customerPhone: "0550667788",
        wilaya: "Sétif",
        commune: "Sétif",
      },
      commA.id,
      commA.id
    );
    if (!createdA2.ok) throw new Error("setup failed");
    await confirmOrder(createdA2.order.id, { id: orderManager.id, role: "ORDER_MANAGER" });
    await claimOrder(createdA2.order.id, stockManager.id);
    await markOrderReady(createdA2.order.id, stockManager.id);
    const bulkResult = await shipAllReadyOrders(orderManager.id);
    expect(bulkResult.shippedIds).toEqual([createdA2.order.id]);

    // 4 transitions from order 1 + 4 transitions from order 2 = 8 notifications for commA
    const allCommA = await listNotifications(commA.id, { limit: 50 });
    expect(allCommA.data).toHaveLength(8);
    expect(allCommA.unreadCount).toBe(8);
  });

  it("handles pre-shipment and post-shipment cancellations, carrier returns, and exchanges accurately", async () => {
    const superadmin = await createUser("SUPERADMIN", "sa", "Super", true);
    const orderManager = await createUser("ORDER_MANAGER", "om", "OM", true);
    const stockManager = await createUser("STOCK_MANAGER", "sm", "SM", true);
    const comm = await createUser("COMMERCIAL", "comm", "Ali", true);
    const product = await createProduct(105, "Thé", "400.00", 50);

    // 1. Commercial pre-shipment cancellation -> notifies SUPERADMIN (ORDER_CANCELLED), not commercial
    const o1 = await createOrder(
      {
        items: [{ productId: product.id, quantity: 1 }],
        customerName: "C1",
        customerPhone: "0551111111",
        wilaya: "Alger",
        commune: "Alger",
      },
      comm.id,
      comm.id
    );
    if (!o1.ok) throw new Error("setup");
    await confirmOrder(o1.order.id, { id: orderManager.id, role: "ORDER_MANAGER" });
    await cancelOrder(o1.order.id, { id: comm.id, role: "COMMERCIAL" });

    const saAfterPreCancel = await listNotifications(superadmin.id);
    expect(saAfterPreCancel.data.map((n) => n.type)).toEqual(["ORDER_CANCELLED", "ORDER_CREATED"]);

    // 2. Commercial post-shipment cancellation -> notifies SUPERADMIN (ORDER_CANCELLED), then manager receiveReturn -> notifies COMMERCIAL
    const o2 = await createOrder(
      {
        items: [{ productId: product.id, quantity: 2 }],
        customerName: "C2",
        customerPhone: "0552222222",
        wilaya: "Alger",
        commune: "Alger",
      },
      comm.id,
      comm.id
    );
    if (!o2.ok) throw new Error("setup");
    await confirmOrder(o2.order.id, { id: orderManager.id, role: "ORDER_MANAGER" });
    await claimOrder(o2.order.id, stockManager.id);
    await markOrderReady(o2.order.id, stockManager.id);
    await shipOrder(o2.order.id, stockManager.id);
    await cancelAfterShipment(o2.order.id, { id: comm.id, role: "COMMERCIAL" });

    const saAfterPostCancel = await listNotifications(superadmin.id);
    expect(saAfterPostCancel.data[0].type).toBe("ORDER_CANCELLED");
    expect(saAfterPostCancel.data[0].title).toContain("Annulation client");

    await receiveReturn(o2.order.id, { id: stockManager.id, role: "STOCK_MANAGER" }, {
      returnedItems: [{ productId: product.id, returnedQuantity: 2, sellableQuantity: 1 }],
    });
    const commAfterReturn = await listNotifications(comm.id);
    expect(commAfterReturn.data[0].type).toBe("ORDER_STATUS_CHANGED");
    expect(commAfterReturn.data[0].title).toContain("Retournée");

    // 3. Exchange by ORDER_MANAGER -> notifies COMMERCIAL ONLY, NOT SUPERADMIN
    const o3 = await createOrder(
      {
        items: [{ productId: product.id, quantity: 2 }],
        customerName: "C3",
        customerPhone: "0553333333",
        wilaya: "Alger",
        commune: "Alger",
      },
      comm.id,
      comm.id
    );
    if (!o3.ok) throw new Error("setup");
    await confirmOrder(o3.order.id, { id: orderManager.id, role: "ORDER_MANAGER" });
    await claimOrder(o3.order.id, stockManager.id);
    await markOrderReady(o3.order.id, stockManager.id);
    await shipOrder(o3.order.id, stockManager.id);

    const saCountBeforeExchange = (await listNotifications(superadmin.id)).data.length;
    const ex = await exchangeOrder(o3.order.id, { id: orderManager.id, role: "ORDER_MANAGER" }, {
      returnedItems: [{ productId: product.id, quantity: 1, sellableQuantity: 1 }],
      replacementItems: [{ productId: product.id, quantity: 1 }],
    });
    expect(ex.ok).toBe(true);

    expect((await listNotifications(superadmin.id)).data.length).toBe(saCountBeforeExchange);
    const commAfterExchange = await listNotifications(comm.id);
    expect(commAfterExchange.data[0].title).toContain("Échange");
    expect(commAfterExchange.data[0].message).toContain("reconfirmation");

    // 4. Manager cancellation notifies owning commercial
    await cancelOrder(o3.order.id, { id: orderManager.id, role: "ORDER_MANAGER" });
    expect((await listNotifications(comm.id)).data[0].title).toContain("Annulée");
  });

  it("supports unread filtering, cursor pagination, cross-user read isolation, mark-all-read, and archived actor cleanup", async () => {
    const superadmin = await createUser("SUPERADMIN", "sa", "Super", true);
    const otherUser = await createUser("SUPERADMIN", "sa2", "Other", true);
    const commercial = await createUser("COMMERCIAL", "comm", "Sami", true);
    const product = await createProduct(106, "Sucre", "150.00", 50);

    for (let i = 1; i <= 3; i++) {
      await createOrder(
        {
          items: [{ productId: product.id, quantity: 1 }],
          customerName: `Client ${i}`,
          customerPhone: "0554444444",
          wilaya: "Alger",
          commune: "Alger",
        },
        commercial.id,
        commercial.id
      );
    }

    const page1 = await listNotifications(superadmin.id, { limit: 2 });
    expect(page1.data).toHaveLength(2);
    expect(page1.unreadCount).toBe(3);
    expect(page1.nextCursor).toBe(page1.data[1].id);

    const page2 = await listNotifications(superadmin.id, { limit: 2, cursor: page1.nextCursor! });
    expect(page2.data).toHaveLength(1);
    expect(page2.nextCursor).toBeNull();
    expect(page2.data[0].id).not.toBe(page1.data[0].id);
    expect(page2.data[0].id).not.toBe(page1.data[1].id);

    // Cross-user isolation
    const forbiddenRead = await markNotificationRead(otherUser.id, page1.data[0].id);
    // Notice otherUser DOES have its own notifications, so test with commercial who has 0
    const commAttempt = await markNotificationRead(commercial.id, page1.data[0].id);
    expect(forbiddenRead.ok).toBe(false);
    expect(commAttempt).toEqual({ ok: false, reason: "not_found" });

    // Single read + idempotency
    const readOne = await markNotificationRead(superadmin.id, page1.data[0].id);
    expect(readOne.ok).toBe(true);
    if (readOne.ok) {
      expect(readOne.notification.isRead).toBe(true);
      expect(readOne.notification.readAt).toBeInstanceOf(Date);
    }
    const unreadOnly = await listNotifications(superadmin.id, { unreadOnly: true });
    expect(unreadOnly.data).toHaveLength(2);
    expect(unreadOnly.unreadCount).toBe(2);

    // Mark all read
    const markedAll = await markAllNotificationsRead(superadmin.id);
    expect(markedAll.updatedCount).toBe(2);
    expect((await listNotifications(superadmin.id)).unreadCount).toBe(0);

    // Archived actor preserves notification with original username
    const archiveRes = await deleteOrArchiveUser(commercial.id, superadmin.id);
    expect(archiveRes.ok).toBe(true);
    const afterArchive = await listNotifications(superadmin.id);
    expect(afterArchive.data[0].actor?.username).toBe("comm");
  });
});
