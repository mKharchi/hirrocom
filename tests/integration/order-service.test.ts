import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "@/lib/auth/password";
import { listOrderOwnerCandidates } from "@/lib/auth/service";
import { AuthorizationError } from "@/lib/auth/types";
import {
  cancelOrder,
  cancelAfterShipment,
  confirmOrder,
  claimOrder,
  createOrder,
  editNotes,
  exchangeOrder,
  getOrderById,
  listOrders,
  listOrdersForExport,
  markOrderReady,
  receiveReturn,
  resolveOrderCommercialId,
  shipAllReadyOrders,
  shipOrder,
} from "@/lib/orders/service";
import type { OrderStatus, SafeOrder } from "@/lib/orders/types";
import { db } from "@/prisma/db";

const PASSWORD = "un-mot-de-passe-solide";
let passwordHash: string;

async function cleanDatabase() {
  await db.orm.public.Notification.where((notification) => notification.id.gt(0)).deleteAll();
  await db.orm.public.Session.where((session) => session.id.gt(0)).deleteAll();
  await db.orm.public.AuthThrottle.where((throttle) => throttle.key.gt("")).deleteAll();
  await db.orm.public.OrderItem.where((item) => item.id.gt(0)).deleteAll();
  await db.orm.public.Order.where((order) => order.id.gt(0)).deleteAll();
  await db.orm.public.Product.where((product) => product.id.gt(0)).deleteAll();
  await db.orm.public.User.where((user) => user.id.gt(0)).deleteAll();
}

async function createUser(
  role: "SUPERADMIN" | "PRODUCT_MANAGER" | "ORDER_MANAGER" | "STOCK_MANAGER" | "COMMERCIAL",
  username: string,
  name: string
) {
  return db.orm.public.User.create({
    name,
    username,
    passwordHash,
    role,
  });
}

async function createProduct(
  id: number,
  name: string,
  price: string,
  isAvailableOrStockQuantity: boolean | number = true,
  createdById?: number
) {
  const isAvailable = typeof isAvailableOrStockQuantity === "boolean" ? isAvailableOrStockQuantity : true;
  const stockQuantity = typeof isAvailableOrStockQuantity === "number" ? isAvailableOrStockQuantity : 100;

  return db.orm.public.Product.create({
    id,
    reference: id,
    name,
    price,
    isAvailable,
    stockQuantity,
    createdById,
  });
}

async function placeOrder(
  commercialId: number,
  items: { productId: number; quantity: number }[],
  overrides: Partial<{
    customerName: string;
    customerPhone: string;
    wilaya: string;
    commune: string;
    notes: string;
    reductionType: "PERCENTAGE" | "FIXED" | null;
    reductionValue: number | null;
    status: OrderStatus;
  }> = {}
): Promise<SafeOrder> {
  const result = await createOrder(
    {
      items,
      customerName: overrides.customerName ?? "Amine Bensalem",
      customerPhone: overrides.customerPhone ?? "0550 12 34 56",
      wilaya: overrides.wilaya ?? "Alger",
      commune: overrides.commune ?? "Bab Ezzouar",
      notes: overrides.notes,
      reductionType: overrides.reductionType,
      reductionValue: overrides.reductionValue,
    },
    commercialId
  );
  if (!result.ok) throw new Error(`Order creation failed: ${result.reason}`);
  await setStatus(result.order.id, overrides.status ?? "CONFIRMED");
  if ((overrides.status ?? "CONFIRMED") !== "PENDING") {
    result.order.status = overrides.status ?? "CONFIRMED";
  }
  return result.order;
}

async function setStatus(id: number, status: OrderStatus, preparedById?: number | null) {
  await db.orm.public.Order.where({ id }).update({
    status,
    ...(preparedById === undefined ? {} : { preparedById }),
  });
}

async function setCreatedAt(id: number, isoDate: string) {
  await db.orm.public.Order.where({ id }).update({ createdAt: new Date(isoDate) });
}

beforeAll(async () => {
  passwordHash = await hashPassword(PASSWORD);
});

beforeEach(cleanDatabase);

describe("pending and confirmation workflow", () => {
  it("keeps manager-created orders pending with notes and confirms without reserving stock again", async () => {
    const commercial = await createUser("COMMERCIAL", "commercial", "Nora");
    const manager = await createUser("ORDER_MANAGER", "manager", "Manager");
    const product = await createProduct(1, "Produit", "100.00");
    const order = await placeOrder(
      commercial.id,
      [{ productId: product.id, quantity: 2 }],
      { status: "PENDING", notes: "BON-100\nLivrer après 16 h" }
    );

    expect(order.status).toBe("PENDING");
    expect(order.notes).toBe("BON-100\nLivrer après 16 h");
    expect((await db.orm.public.Product.first({ id: product.id }))?.stockQuantity).toBe(98);

    const confirmed = await confirmOrder(order.id, { id: manager.id, role: "ORDER_MANAGER" }, "");
    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) return;
    expect(confirmed.order.status).toBe("CONFIRMED");
    expect(confirmed.order.notes).toBe("BON-100\nLivrer après 16 h");
    expect((await db.orm.public.Product.first({ id: product.id }))?.stockQuantity).toBe(98);
  });

  it("allows an authorized manager to edit and clear notes, but not after cancellation", async () => {
    const commercial = await createUser("COMMERCIAL", "notes-commercial", "Nora");
    const manager = await createUser("ORDER_MANAGER", "notes-manager", "Manager");
    await createProduct(1, "Produit", "100.00");
    const order = await placeOrder(commercial.id, [{ productId: 1, quantity: 1 }]);

    const denied = await editNotes(order.id, { id: commercial.id, role: "COMMERCIAL" }, "Non autorisé");
    expect(denied).toMatchObject({ ok: false, reason: "forbidden" });

    const edited = await editNotes(order.id, { id: manager.id, role: "ORDER_MANAGER" }, "Première ligne\nDeuxième ligne");
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    expect(edited.order.notes).toBe("Première ligne\nDeuxième ligne");

    const cleared = await editNotes(order.id, { id: manager.id, role: "ORDER_MANAGER" }, "");
    expect(cleared.ok).toBe(true);
    if (!cleared.ok) return;
    expect(cleared.order.notes).toBeNull();

    await setStatus(order.id, "CANCELLED");
    expect(
      await editNotes(order.id, { id: manager.id, role: "ORDER_MANAGER" }, "Après annulation")
    ).toMatchObject({ ok: false, reason: "conflict" });
  });
});

describe("order creation snapshots and totals", () => {
  it("reserves the full ordered quantity and disables a product when stock reaches zero", async () => {
    const commercial = await createUser("COMMERCIAL", "stock-commercial", "Nora");
    const product = await db.orm.public.Product.create({
      reference: 7001,
      name: "Produit stocké",
      price: "100.00",
      isAvailable: true,
      stockQuantity: 5,
    });

    const order = await placeOrder(commercial.id, [{ productId: product.id, quantity: 3 }]);
    expect(order.items[0]?.quantity).toBe(3);
    expect(await db.orm.public.Product.first({ id: product.id })).toMatchObject({
      stockQuantity: 2,
      isAvailable: true,
    });

    await placeOrder(commercial.id, [{ productId: product.id, quantity: 2 }]);
    expect(await db.orm.public.Product.first({ id: product.id })).toMatchObject({
      stockQuantity: 0,
      isAvailable: false,
    });
  });

  it("snapshots product name and unit price and computes the total server-side", async () => {
    const admin = await createUser("SUPERADMIN", "admin", "Administrateur");
    const commercial = await createUser("COMMERCIAL", "commercial", "Yasmine Kaci");
    await createProduct(1001, "Café Arabica 250g", "600.00", true, admin.id);
    await createProduct(1002, "Thé Vert 100g", "550.50", true, admin.id);

    const order = await placeOrder(commercial.id, [
      { productId: 1001, quantity: 2 },
      { productId: 1002, quantity: 3 },
    ]);

    expect(order.status).toBe("CONFIRMED");
    expect(order.commercialId).toBe(commercial.id);
    expect(order.preparedById).toBeNull();
    expect(order.totalAmount).toBe("2851.50");
    expect(order.items).toHaveLength(2);

    const lines = [...order.items].sort((a, b) => a.productId - b.productId);
    expect(lines).toEqual([
      {
        id: expect.any(Number),
        productId: 1001,
        productReference: 1001,
        productName: "Café Arabica 250g",
        quantity: 2,
        unitPrice: "600.00",
      },
      {
        id: expect.any(Number),
        productId: 1002,
        productReference: 1002,
        productName: "Thé Vert 100g",
        quantity: 3,
        unitPrice: "550.50",
      },
    ]);

    // Renaming or repricing the catalog product must not rewrite history.
    await db.orm.public.Product.where({ id: 1001 }).update({
      name: "Café Arabica 500g",
      price: "999.00",
    });

    const reloaded = await getOrderById(order.id);
    expect(reloaded?.totalAmount).toBe("2851.50");
    expect(
      reloaded?.items.find((item) => item.productId === 1001)
    ).toMatchObject({
      productName: "Café Arabica 250g",
      unitPrice: "600.00",
      quantity: 2,
    });
  });

  it("applies a percentage reduction (e.g. 20% / multiplying by 0.8)", async () => {
    const commercial = await createUser("COMMERCIAL", "commercial", "Yasmine Kaci");
    await createProduct(1, "Produit A", "1000.00");

    const order = await placeOrder(
      commercial.id,
      [{ productId: 1, quantity: 1 }],
      { reductionType: "PERCENTAGE", reductionValue: 20 }
    );

    expect(order.subtotalAmount).toBe("1000.00");
    expect(order.reductionType).toBe("PERCENTAGE");
    expect(order.reductionValue).toBe("20.00");
    expect(order.reductionAmount).toBe("200.00");
    expect(order.totalAmount).toBe("800.00");
  });

  it("applies a fixed amount reduction", async () => {
    const commercial = await createUser("COMMERCIAL", "commercial", "Yasmine Kaci");
    await createProduct(1, "Produit A", "1000.00");

    const order = await placeOrder(
      commercial.id,
      [{ productId: 1, quantity: 1 }],
      { reductionType: "FIXED", reductionValue: 300 }
    );

    expect(order.subtotalAmount).toBe("1000.00");
    expect(order.reductionType).toBe("FIXED");
    expect(order.reductionValue).toBe("300.00");
    expect(order.reductionAmount).toBe("300.00");
    expect(order.totalAmount).toBe("700.00");
  });

  it("ignores client-supplied prices and totals because they are not part of the schema", async () => {
    const commercial = await createUser("COMMERCIAL", "commercial", "Yasmine Kaci");
    await createProduct(1, "Produit A", "100.00");

    const order = await placeOrder(commercial.id, [
      // Extra fields simulate a malicious client payload; zod strips them.
      { productId: 1, quantity: 2, unitPrice: "0.01", total: 0 } as never,
    ]);

    expect(order.totalAmount).toBe("200.00");
    expect(order.items[0]).toMatchObject({ unitPrice: "100.00", quantity: 2 });
  });

  it("rejects unavailable or missing products without creating a partial order", async () => {
    const commercial = await createUser("COMMERCIAL", "commercial", "Yasmine Kaci");
    await createProduct(1, "Produit disponible", "100.00", true);
    await createProduct(2, "Produit indisponible", "200.00", false);

    const result = await createOrder(
      {
        items: [
          { productId: 1, quantity: 1 },
          { productId: 2, quantity: 1 },
          { productId: 999, quantity: 1 },
        ],
        customerName: "Amine Bensalem",
        customerPhone: "0550 12 34 56",
        wilaya: "Alger",
        commune: "Bab Ezzouar",
      },
      commercial.id
    );

    expect(result).toEqual({
      ok: false,
      reason: "unavailable_products",
      productIds: [2, 999],
    });
    expect(await db.orm.public.Order.where((order) => order.id.gt(0)).all()).toHaveLength(0);
    expect(
      await db.orm.public.OrderItem.where((item) => item.id.gt(0)).all()
    ).toHaveLength(0);
  });

  it("rejects duplicate product lines before writing anything", async () => {
    const commercial = await createUser("COMMERCIAL", "commercial", "Yasmine Kaci");
    await createProduct(1, "Produit A", "100.00");

    await expect(
      createOrder(
        {
          items: [
            { productId: 1, quantity: 1 },
            { productId: 1, quantity: 2 },
          ],
          customerName: "Amine Bensalem",
          customerPhone: "0550 12 34 56",
          wilaya: "Alger",
          commune: "Bab Ezzouar",
        },
        commercial.id
      )
    ).rejects.toThrow(/ne peut apparaître qu'une seule fois/);

    expect(await db.orm.public.Order.where((order) => order.id.gt(0)).all()).toHaveLength(0);
  });
});

describe("order listing, scoping and filters", () => {
  it("scopes commercial listings while admin-style unfiltered listing sees all", async () => {
    const commercialA = await createUser("COMMERCIAL", "commercial-a", "Commercial A");
    const commercialB = await createUser("COMMERCIAL", "commercial-b", "Commercial B");
    await createProduct(1, "Produit A", "100.00");

    const orderA = await placeOrder(
      commercialA.id,
      [{ productId: 1, quantity: 1 }],
      { customerName: "Client Alpha", customerPhone: "0550 00 00 01", wilaya: "Alger" }
    );
    const orderB = await placeOrder(
      commercialB.id,
      [{ productId: 1, quantity: 2 }],
      { customerName: "Client Beta", customerPhone: "0550 00 00 02", wilaya: "Oran" }
    );

    const ownA = await listOrders({ commercialId: commercialA.id });
    expect(ownA.data.map((order: SafeOrder) => order.id)).toEqual([orderA.id]);

    const ownB = await listOrders({ commercialId: commercialB.id });
    expect(ownB.data.map((order: SafeOrder) => order.id)).toEqual([orderB.id]);

    const all = await listOrders();
    expect(all.data.map((order: SafeOrder) => order.id).sort()).toEqual([orderA.id, orderB.id].sort());
  });

  it("filters by status, search term, wilaya and combined criteria", async () => {
    const commercialA = await createUser("COMMERCIAL", "commercial-a", "Commercial A");
    const commercialB = await createUser("COMMERCIAL", "commercial-b", "Commercial B");
    await createProduct(1, "Produit A", "100.00");

    await placeOrder(
      commercialA.id,
      [{ productId: 1, quantity: 1 }],
      {
        customerName: "Amine Bensalem",
        customerPhone: "0550 11 22 33",
        wilaya: "Alger",
        notes: "Livraison urgente\nAppeler avant",
      }
    );
    const readyOran = await placeOrder(
      commercialB.id,
      [{ productId: 1, quantity: 1 }],
      { customerName: "Sofia Haddad", customerPhone: "0661 44 55 66", wilaya: "Oran" }
    );
    const confirmedOran = await placeOrder(
      commercialA.id,
      [{ productId: 1, quantity: 1 }],
      { customerName: "Sofia Mansouri", customerPhone: "0770 77 88 99", wilaya: "Oran" }
    );
    await setStatus(readyOran.id, "READY");

    expect((await listOrders({ status: "READY" })).data.map((o: SafeOrder) => o.id)).toEqual([
      readyOran.id,
    ]);

    expect(
      (await listOrders({ search: "sofia" })).data.map((o: SafeOrder) => o.id).sort()
    ).toEqual([readyOran.id, confirmedOran.id].sort());

    expect(
      (await listOrders({ search: "0661" })).data.map((o: SafeOrder) => o.id)
    ).toEqual([readyOran.id]);

    expect(
      (await listOrders({ search: "livraison urgente" })).data.map((o: SafeOrder) => o.customerName)
    ).toEqual(["Amine Bensalem"]);

    expect(
      (await listOrders({ wilaya: "ora" })).data.map((o: SafeOrder) => o.id).sort()
    ).toEqual([readyOran.id, confirmedOran.id].sort());

    expect(
      (
        await listOrders({
          commercialId: commercialA.id,
          status: "CONFIRMED",
          wilaya: "Oran",
          search: "mansouri",
        })
      ).data.map((o: SafeOrder) => o.id)
    ).toEqual([confirmedOran.id]);
  });

  it("filters by inclusive created-at date range", async () => {
    const commercial = await createUser("COMMERCIAL", "commercial", "Commercial");
    await createProduct(1, "Produit A", "100.00");

    const oldOrder = await placeOrder(commercial.id, [{ productId: 1, quantity: 1 }]);
    const recentOrder = await placeOrder(commercial.id, [{ productId: 1, quantity: 1 }]);
    await setCreatedAt(oldOrder.id, "2026-10-01T12:00:00.000Z");
    await setCreatedAt(recentOrder.id, "2026-11-15T12:00:00.000Z");

    expect(
      (await listOrders({ from: "2026-11-01", to: "2026-11-30" })).data.map((o: SafeOrder) => o.id)
    ).toEqual([recentOrder.id]);

    expect(
      (await listOrders({ from: "2026-10-01", to: "2026-10-31" })).data.map((o: SafeOrder) => o.id)
    ).toEqual([oldOrder.id]);

    expect(
      (await listOrders({ from: "2026-09-01", to: "2026-12-31" })).data.map((o: SafeOrder) => o.id).sort()
    ).toEqual([oldOrder.id, recentOrder.id].sort());
  });

  it("caps page size and exposes a cursor for the next page", async () => {
    const commercial = await createUser("COMMERCIAL", "commercial", "Commercial");
    await createProduct(1, "Produit A", "100.00");

    const first = await placeOrder(commercial.id, [{ productId: 1, quantity: 1 }]);
    const second = await placeOrder(commercial.id, [{ productId: 1, quantity: 1 }]);
    const third = await placeOrder(commercial.id, [{ productId: 1, quantity: 1 }]);
    await setCreatedAt(first.id, "2026-11-01T10:00:00.000Z");
    await setCreatedAt(second.id, "2026-11-02T10:00:00.000Z");
    await setCreatedAt(third.id, "2026-11-03T10:00:00.000Z");

    const page = await listOrders({ limit: 2 });
    expect(page.data.map((o: SafeOrder) => o.id)).toEqual([third.id, second.id]);
    expect(page.nextCursor).toBe(second.id);
  });
});

describe("claiming and readiness", () => {
  it("lets a commercial claim a CONFIRMED order and records the preparer", async () => {
    const commercial = await createUser("COMMERCIAL", "commercial", "Karim");
    await createProduct(1, "Produit A", "100.00");
    const order = await placeOrder(commercial.id, [{ productId: 1, quantity: 1 }]);

    const claimed = await claimOrder(order.id, commercial.id);
    expect(claimed.ok).toBe(true);
    if (!claimed.ok) return;
    expect(claimed.order.status).toBe("PREPARING");
    expect(claimed.order.preparedById).toBe(commercial.id);
    expect(claimed.order.preparedBy).toMatchObject({ id: commercial.id, name: "Karim" });
  });

  it("returns a conflict when a second commercial claims the same order", async () => {
    const commercialA = await createUser("COMMERCIAL", "commercial-a", "Karim");
    const commercialB = await createUser("COMMERCIAL", "commercial-b", "Nadia");
    await createProduct(1, "Produit A", "100.00");
    const order = await placeOrder(commercialA.id, [{ productId: 1, quantity: 1 }]);

    expect((await claimOrder(order.id, commercialA.id)).ok).toBe(true);
    expect(await claimOrder(order.id, commercialB.id)).toEqual({
      ok: false,
      reason: "conflict",
    });

    const reloaded = await getOrderById(order.id);
    expect(reloaded?.preparedById).toBe(commercialA.id);
    expect(reloaded?.status).toBe("PREPARING");
  });

  it("allows exactly one winner in a simultaneous claim race", async () => {
    const commercialA = await createUser("COMMERCIAL", "commercial-a", "Karim");
    const commercialB = await createUser("COMMERCIAL", "commercial-b", "Nadia");
    await createProduct(1, "Produit A", "100.00");
    const order = await placeOrder(commercialA.id, [{ productId: 1, quantity: 1 }]);

    const results = await Promise.all([
      claimOrder(order.id, commercialA.id),
      claimOrder(order.id, commercialB.id),
    ]);

    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok && result.reason === "conflict")).toHaveLength(1);

    const reloaded = await getOrderById(order.id);
    expect(reloaded?.status).toBe("PREPARING");
    expect([commercialA.id, commercialB.id]).toContain(reloaded?.preparedById);
  });

  it("returns not_found for an unknown order and conflict for a non-CONFIRMED order", async () => {
    const commercial = await createUser("COMMERCIAL", "commercial", "Karim");
    await createProduct(1, "Produit A", "100.00");
    const order = await placeOrder(commercial.id, [{ productId: 1, quantity: 1 }]);

    expect(await claimOrder(999999, commercial.id)).toEqual({
      ok: false,
      reason: "not_found",
    });

    await setStatus(order.id, "CANCELLED");
    expect(await claimOrder(order.id, commercial.id)).toEqual({
      ok: false,
      reason: "conflict",
    });
  });

  it("only lets the preparer mark the order ready", async () => {
    const commercialA = await createUser("COMMERCIAL", "commercial-a", "Karim");
    const commercialB = await createUser("COMMERCIAL", "commercial-b", "Nadia");
    await createProduct(1, "Produit A", "100.00");
    const order = await placeOrder(commercialA.id, [{ productId: 1, quantity: 1 }]);

    await claimOrder(order.id, commercialA.id);

    expect(await markOrderReady(order.id, commercialB.id)).toEqual({
      ok: false,
      reason: "forbidden",
    });
    expect((await getOrderById(order.id))?.status).toBe("PREPARING");

    const ready = await markOrderReady(order.id, commercialA.id);
    expect(ready.ok).toBe(true);
    if (!ready.ok) return;
    expect(ready.order.status).toBe("READY");
    expect(ready.order.preparedById).toBe(commercialA.id);

    expect(await markOrderReady(order.id, commercialA.id)).toEqual({
      ok: false,
      reason: "conflict",
    });
  });

  it("returns not_found when marking an unknown order ready", async () => {
    const commercial = await createUser("COMMERCIAL", "commercial", "Karim");
    expect(await markOrderReady(999999, commercial.id)).toEqual({
      ok: false,
      reason: "not_found",
    });
  });
});

describe("cancellation permissions", () => {
  it("lets the owning commercial cancel a CONFIRMED order", async () => {
    const owner = await createUser("COMMERCIAL", "owner", "Owner");
    await createProduct(1, "Produit A", "100.00");
    const order = await placeOrder(owner.id, [{ productId: 1, quantity: 1 }]);

    const result = await cancelOrder(order.id, { id: owner.id, role: "COMMERCIAL" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.order.status).toBe("CANCELLED");
  });

  it("forbids another commercial from cancelling the order", async () => {
    const owner = await createUser("COMMERCIAL", "owner", "Owner");
    const other = await createUser("COMMERCIAL", "other", "Other");
    await createProduct(1, "Produit A", "100.00");
    const order = await placeOrder(owner.id, [{ productId: 1, quantity: 1 }]);

    expect(await cancelOrder(order.id, { id: other.id, role: "COMMERCIAL" })).toEqual({
      ok: false,
      reason: "forbidden",
    });
    expect((await getOrderById(order.id))?.status).toBe("CONFIRMED");
  });

  it("lets the owning commercial cancel even after preparation started", async () => {
    const owner = await createUser("COMMERCIAL", "owner", "Owner");
    await createProduct(1, "Produit A", "100.00");
    const order = await placeOrder(owner.id, [{ productId: 1, quantity: 1 }]);
    await claimOrder(order.id, owner.id);

    const result = await cancelOrder(order.id, { id: owner.id, role: "COMMERCIAL" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.order.status).toBe("CANCELLED");
  });

  it("lets an admin cancel only pre-shipment statuses", async () => {
    const admin = await createUser("SUPERADMIN", "admin", "Admin");
    const commercial = await createUser("COMMERCIAL", "commercial", "Commercial");
    await createProduct(1, "Produit A", "100.00");

    for (const status of ["PENDING", "CONFIRMED", "PREPARING", "READY"] as const) {
      const order = await placeOrder(commercial.id, [{ productId: 1, quantity: 1 }]);
      if (status === "PENDING") {
        await setStatus(order.id, "PENDING");
      } else if (status === "PREPARING" || status === "READY") {
        await claimOrder(order.id, commercial.id);
        if (status === "READY") await markOrderReady(order.id, commercial.id);
      }

      const result = await cancelOrder(order.id, { id: admin.id, role: "SUPERADMIN" });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.order.status).toBe("CANCELLED");
    }
  });

  it("refuses ordinary cancellation for terminal and post-shipment statuses", async () => {
    const admin = await createUser("SUPERADMIN", "admin", "Admin");
    const commercial = await createUser("COMMERCIAL", "commercial", "Commercial");
    await createProduct(1, "Produit A", "100.00");
    const order = await placeOrder(commercial.id, [{ productId: 1, quantity: 1 }]);

    // First cancel succeeds
    expect((await cancelOrder(order.id, { id: admin.id, role: "SUPERADMIN" })).ok).toBe(true);
    // Second cancel on CANCELLED is terminal
    expect(await cancelOrder(order.id, { id: admin.id, role: "SUPERADMIN" })).toEqual({
      ok: false,
      reason: "conflict",
    });

    // SHIPPED orders use the dedicated post-shipment cancellation flow.
    const shipped = await placeOrder(commercial.id, [{ productId: 1, quantity: 1 }]);
    await setStatus(shipped.id, "SHIPPED");
    expect(await cancelOrder(shipped.id, { id: admin.id, role: "SUPERADMIN" })).toEqual({
      ok: false,
      reason: "conflict",
    });
  });

  it("returns not_found for an unknown order", async () => {
    const admin = await createUser("SUPERADMIN", "admin", "Admin");
    expect(await cancelOrder(999999, { id: admin.id, role: "SUPERADMIN" })).toEqual({
      ok: false,
      reason: "not_found",
    });
  });
});

describe("shipment handoff", () => {
  it("ships a READY order individually and rejects any other status", async () => {
    await createUser("SUPERADMIN", "admin", "Admin");
    const commercial = await createUser("COMMERCIAL", "commercial", "Commercial");
    await createProduct(1, "Produit A", "100.00");

    const confirmed = await placeOrder(commercial.id, [{ productId: 1, quantity: 1 }]);
    expect(await shipOrder(confirmed.id)).toEqual({ ok: false, reason: "conflict" });

    const ready = await placeOrder(commercial.id, [{ productId: 1, quantity: 1 }]);
    await setStatus(ready.id, "READY", commercial.id);

    const result = await shipOrder(ready.id);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.order.status).toBe("SHIPPED");

    expect(await shipOrder(999999)).toEqual({ ok: false, reason: "not_found" });
  });

  it("bulk-ships every READY order and nothing else", async () => {
    const commercialA = await createUser("COMMERCIAL", "commercial-a", "A");
    const commercialB = await createUser("COMMERCIAL", "commercial-b", "B");
    await createProduct(1, "Produit A", "100.00");

    const readyOne = await placeOrder(commercialA.id, [{ productId: 1, quantity: 1 }]);
    const readyTwo = await placeOrder(commercialB.id, [{ productId: 1, quantity: 1 }]);
    const confirmed = await placeOrder(commercialA.id, [{ productId: 1, quantity: 1 }]);
    const cancelled = await placeOrder(commercialB.id, [{ productId: 1, quantity: 1 }]);

    await setStatus(readyOne.id, "READY", commercialA.id);
    await setStatus(readyTwo.id, "READY", commercialB.id);
    await setStatus(cancelled.id, "CANCELLED");

    const result = await shipAllReadyOrders();
    expect(result.count).toBe(2);
    expect(result.shippedIds.sort()).toEqual([readyOne.id, readyTwo.id].sort());

    expect((await getOrderById(readyOne.id))?.status).toBe("SHIPPED");
    expect((await getOrderById(readyTwo.id))?.status).toBe("SHIPPED");
    expect((await getOrderById(confirmed.id))?.status).toBe("CONFIRMED");
    expect((await getOrderById(cancelled.id))?.status).toBe("CANCELLED");

    expect(await shipAllReadyOrders()).toEqual({ shippedIds: [], count: 0 });
  });
});

describe("export filter logic", () => {
  it("returns exactly the same filtered set as the list endpoint", async () => {
    const commercialA = await createUser("COMMERCIAL", "commercial-a", "A");
    const commercialB = await createUser("COMMERCIAL", "commercial-b", "B");
    await createProduct(1, "Produit A", "100.00");

    const algerConfirmed = await placeOrder(
      commercialA.id,
      [{ productId: 1, quantity: 1 }],
      { customerName: "Amine Bensalem", customerPhone: "0550 11 22 33", wilaya: "Alger" }
    );
    const oranReady = await placeOrder(
      commercialB.id,
      [{ productId: 1, quantity: 1 }],
      { customerName: "Sofia Haddad", customerPhone: "0661 44 55 66", wilaya: "Oran" }
    );
    const oranCancelled = await placeOrder(
      commercialB.id,
      [{ productId: 1, quantity: 1 }],
      { customerName: "Nabil Toumi", customerPhone: "0770 77 88 99", wilaya: "Oran" }
    );
    await setStatus(oranReady.id, "READY");
    await setStatus(oranCancelled.id, "CANCELLED");
    await setCreatedAt(algerConfirmed.id, "2026-11-01T09:00:00.000Z");
    await setCreatedAt(oranReady.id, "2026-11-10T09:00:00.000Z");
    await setCreatedAt(oranCancelled.id, "2026-11-20T09:00:00.000Z");

    const filtersList = [
      {},
      { status: "READY" as const },
      { commercialId: commercialB.id },
      { wilaya: "oran" },
      { search: "sofia" },
      { search: "0550" },
      { from: "2026-11-05", to: "2026-11-15" },
      { commercialId: commercialB.id, status: "CANCELLED" as const, wilaya: "Oran" },
    ];

    for (const filters of filtersList) {
      const list = await listOrders({ ...filters, limit: 100 });
      const exported = await listOrdersForExport(filters);
      expect(exported.map((order: SafeOrder) => order.id)).toEqual(list.data.map((order: SafeOrder) => order.id));
    }
  });

  it("serializes full order details needed by the spreadsheet", async () => {
    const commercial = await createUser("COMMERCIAL", "commercial", "Yasmine Kaci");
    await createProduct(1, "Produit A", "600.00");
    const order = await placeOrder(commercial.id, [{ productId: 1, quantity: 2 }]);

    const [exported] = await listOrdersForExport({ commercialId: commercial.id });
    expect(exported).toMatchObject({
      id: order.id,
      customerName: "Amine Bensalem",
      customerPhone: "0550 12 34 56",
      wilaya: "Alger",
      commune: "Bab Ezzouar",
      totalAmount: "1200.00",
      status: "CONFIRMED",
    });
    expect(exported.commercial).toMatchObject({ id: commercial.id, name: "Yasmine Kaci" });
    expect(exported.items).toHaveLength(1);
    expect(exported.items[0]).toMatchObject({
      productName: "Produit A",
      quantity: 2,
      unitPrice: "600.00",
    });
  });
});

describe("order commercial ownership resolution and superadmin self-ownership", () => {
  it("resolves commercialId per role rules (COMMERCIAL self, SUPERADMIN default self or commercial, ORDER_MANAGER strict)", async () => {
    const superadmin = await createUser("SUPERADMIN", "superadmin", "Super Admin");
    const orderManager = await createUser("ORDER_MANAGER", "om", "Order Manager");
    const stockManager = await createUser("STOCK_MANAGER", "sm", "Stock Manager");
    const commercial = await createUser("COMMERCIAL", "comm", "Commercial Un");

    // COMMERCIAL always self-assigns
    await expect(
      resolveOrderCommercialId({ id: commercial.id, role: "COMMERCIAL" }, undefined)
    ).resolves.toEqual({ ok: true, commercialId: commercial.id });
    await expect(
      resolveOrderCommercialId({ id: commercial.id, role: "COMMERCIAL" }, superadmin.id)
    ).resolves.toEqual({ ok: true, commercialId: commercial.id });

    // SUPERADMIN defaults to self when omitted or targeting self
    await expect(
      resolveOrderCommercialId({ id: superadmin.id, role: "SUPERADMIN" }, undefined)
    ).resolves.toEqual({ ok: true, commercialId: superadmin.id });
    await expect(
      resolveOrderCommercialId({ id: superadmin.id, role: "SUPERADMIN" }, superadmin.id)
    ).resolves.toEqual({ ok: true, commercialId: superadmin.id });

    // SUPERADMIN can delegate to a valid COMMERCIAL, but rejects non-commercials / missing users
    await expect(
      resolveOrderCommercialId({ id: superadmin.id, role: "SUPERADMIN" }, commercial.id)
    ).resolves.toEqual({ ok: true, commercialId: commercial.id });
    await expect(
      resolveOrderCommercialId({ id: superadmin.id, role: "SUPERADMIN" }, stockManager.id)
    ).resolves.toEqual({ ok: false, message: "Le commercial responsable est invalide." });
    await expect(
      resolveOrderCommercialId({ id: superadmin.id, role: "SUPERADMIN" }, 999999)
    ).resolves.toEqual({ ok: false, message: "Le commercial responsable est invalide." });

    // ORDER_MANAGER requires a valid COMMERCIAL
    await expect(
      resolveOrderCommercialId({ id: orderManager.id, role: "ORDER_MANAGER" }, undefined)
    ).resolves.toEqual({
      ok: false,
      message: "Un commercial responsable est requis pour cette commande.",
    });
    await expect(
      resolveOrderCommercialId({ id: orderManager.id, role: "ORDER_MANAGER" }, superadmin.id)
    ).resolves.toEqual({ ok: false, message: "Le commercial responsable est invalide." });
    await expect(
      resolveOrderCommercialId({ id: orderManager.id, role: "ORDER_MANAGER" }, commercial.id)
    ).resolves.toEqual({ ok: true, commercialId: commercial.id });

    // STOCK_MANAGER cannot create orders
    await expect(
      resolveOrderCommercialId({ id: stockManager.id, role: "STOCK_MANAGER" }, commercial.id)
    ).rejects.toThrow(AuthorizationError);
  });

  it("supports superadmin-owned orders across create, list, filter, export, and commercial scoping", async () => {
    const superadmin = await createUser("SUPERADMIN", "boss", "Patron");
    const commercial = await createUser("COMMERCIAL", "comm", "Vendeur");
    await createUser("ORDER_MANAGER", "om", "Gestionnaire");
    await createUser("STOCK_MANAGER", "sm", "Stock");
    await createProduct(1, "Café", "500.00", true, superadmin.id);

    const candidates = await listOrderOwnerCandidates();
    expect(candidates.map((u) => u.username).sort()).toEqual(["boss", "comm"]);

    const selfOrder = await placeOrder(superadmin.id, [{ productId: 1, quantity: 2 }]);
    expect(selfOrder.commercialId).toBe(superadmin.id);
    expect(selfOrder.commercial).toMatchObject({ id: superadmin.id, name: "Patron" });

    // Invisible to commercials' scoped queries
    expect((await listOrders({ commercialId: commercial.id })).data).toHaveLength(0);

    // Visible in admin unfiltered list and filtered by superadmin ID + exported cleanly
    const adminFiltered = await listOrders({ commercialId: superadmin.id });
    expect(adminFiltered.data.map((o: SafeOrder) => o.id)).toEqual([selfOrder.id]);

    const exported = await listOrdersForExport({ commercialId: superadmin.id });
    expect(exported.map((o: SafeOrder) => o.id)).toEqual([selfOrder.id]);
    expect(exported[0]?.commercial?.name).toBe("Patron");
  });
});


describe("exchange workflow", () => {
  it("exchanges a SHIPPED order: same ID, resets to PENDING, records audit, recalculates total", async () => {
    const manager = await createUser("SUPERADMIN", "admin", "Admin");
    const commercial = await createUser("COMMERCIAL", "commercial", "Commercial");
    await createProduct(1, "Produit A", "200.00");
    await createProduct(2, "Produit B", "150.00");

    const order = await placeOrder(commercial.id, [
      { productId: 1, quantity: 2 },
    ]);
    const originalId = order.id;
    await setStatus(order.id, "SHIPPED");

    const result = await exchangeOrder(originalId, { id: manager.id, role: "SUPERADMIN" }, {
      returnedItems: [{ productId: 1, quantity: 1, sellableQuantity: 1 }],
      replacementItems: [{ productId: 2, quantity: 1 }],
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Same order ID
    expect(result.order.id).toBe(originalId);
    // Reverted to PENDING
    expect(result.order.status).toBe("PENDING");
    // preparedById cleared
    expect(result.order.preparedById).toBeNull();
    // Items updated: 1× produit A retained + 1× produit B added
    const items = result.order.items;
    const lineA = items.find((item) => item.productId === 1);
    const lineB = items.find((item) => item.productId === 2);
    expect(lineA?.quantity).toBe(1);
    expect(lineB?.quantity).toBe(1);
    // Total recalculated: 200 + 150 = 350
    expect(Number(result.order.totalAmount)).toBeCloseTo(350, 2);
  });

  it("exchanges a DELIVERED order successfully", async () => {
    const manager = await createUser("ORDER_MANAGER", "manager", "Manager");
    const commercial = await createUser("COMMERCIAL", "commercial", "Commercial");
    await createProduct(1, "Produit A", "100.00");

    const order = await placeOrder(commercial.id, [{ productId: 1, quantity: 2 }]);
    await setStatus(order.id, "DELIVERED");

    const result = await exchangeOrder(order.id, { id: manager.id, role: "ORDER_MANAGER" }, {
      returnedItems: [{ productId: 1, quantity: 1, sellableQuantity: 0 }],
      replacementItems: [],
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.order.status).toBe("PENDING");
    expect(result.order.id).toBe(order.id);
  });

  it("forbids COMMERCIAL role from exchanging", async () => {
    const commercial = await createUser("COMMERCIAL", "commercial", "Commercial");
    await createProduct(1, "Produit A", "100.00");
    const order = await placeOrder(commercial.id, [{ productId: 1, quantity: 1 }]);
    await setStatus(order.id, "SHIPPED");

    const result = await exchangeOrder(order.id, { id: commercial.id, role: "COMMERCIAL" }, {
      returnedItems: [],
      replacementItems: [{ productId: 1, quantity: 1 }],
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("forbidden");
  });

  it("rejects exchange on PENDING, CONFIRMED, PREPARING, READY, CANCELLED orders", async () => {
    const manager = await createUser("SUPERADMIN", "admin", "Admin");
    const commercial = await createUser("COMMERCIAL", "commercial", "Commercial");
    await createProduct(1, "Produit A", "100.00");

    for (const status of ["PENDING", "CONFIRMED", "PREPARING", "READY", "CANCELLED"] as const) {
      const order = await placeOrder(commercial.id, [{ productId: 1, quantity: 1 }]);
      await setStatus(order.id, status);

      const result = await exchangeOrder(order.id, { id: manager.id, role: "SUPERADMIN" }, {
        returnedItems: [],
        replacementItems: [{ productId: 1, quantity: 1 }],
      });

      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe("conflict");
    }
  });

  it("rejects when returned quantity exceeds the order line quantity", async () => {
    const manager = await createUser("SUPERADMIN", "admin", "Admin");
    const commercial = await createUser("COMMERCIAL", "commercial", "Commercial");
    await createProduct(1, "Produit A", "100.00");

    const order = await placeOrder(commercial.id, [{ productId: 1, quantity: 2 }]);
    await setStatus(order.id, "SHIPPED");

    const result = await exchangeOrder(order.id, { id: manager.id, role: "SUPERADMIN" }, {
      returnedItems: [{ productId: 1, quantity: 5, sellableQuantity: 0 }],
      replacementItems: [],
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("conflict");
  });

  it("rejects replacement products that are out of stock or inactive", async () => {
    const manager = await createUser("SUPERADMIN", "admin", "Admin");
    const commercial = await createUser("COMMERCIAL", "commercial", "Commercial");
    await createProduct(1, "Produit A", "100.00");
    await createProduct(2, "Produit B", "50.00", false); // isAvailable=false

    const order = await placeOrder(commercial.id, [{ productId: 1, quantity: 1 }]);
    await setStatus(order.id, "SHIPPED");

    const result = await exchangeOrder(order.id, { id: manager.id, role: "SUPERADMIN" }, {
      returnedItems: [],
      replacementItems: [{ productId: 2, quantity: 1 }],
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("unavailable_products");
    expect(result.productIds).toContain(2);
  });

  it("only restocks sellable returned units, not unsellable ones", async () => {
    const manager = await createUser("SUPERADMIN", "admin", "Admin");
    const commercial = await createUser("COMMERCIAL", "commercial", "Commercial");
    await createProduct(1, "Produit A", "100.00");

    const stockBefore = (await db.orm.public.Product.first({ id: 1 }))!.stockQuantity;

    const order = await placeOrder(commercial.id, [{ productId: 1, quantity: 2 }]);
    // placeOrder reserves 2 units from stock
    const stockAfterOrder = (await db.orm.public.Product.first({ id: 1 }))!.stockQuantity;
    expect(stockAfterOrder).toBe(stockBefore - 2);

    await setStatus(order.id, "SHIPPED");

    // Return 2 units, only 1 sellable
    const result = await exchangeOrder(order.id, { id: manager.id, role: "SUPERADMIN" }, {
      returnedItems: [{ productId: 1, quantity: 2, sellableQuantity: 1 }],
      replacementItems: [],
    });

    expect(result.ok).toBe(true);
    const stockAfterExchange = (await db.orm.public.Product.first({ id: 1 }))!.stockQuantity;
    // Only 1 sellable unit returned to stock
    expect(stockAfterExchange).toBe(stockAfterOrder + 1);
  });

  it("reserves replacement stock and rolls back atomically on conflict", async () => {
    const manager = await createUser("SUPERADMIN", "admin", "Admin");
    const commercial = await createUser("COMMERCIAL", "commercial", "Commercial");
    await createProduct(1, "Produit A", "100.00");
    // Produit B: only 1 in stock
    await db.orm.public.Product.create({
      id: 2,
      reference: 2,
      name: "Produit B",
      price: "150.00",
      isAvailable: true,
      stockQuantity: 1,
    });

    const order = await placeOrder(commercial.id, [{ productId: 1, quantity: 1 }]);
    await setStatus(order.id, "SHIPPED");

    // Request 2 of Produit B when only 1 is available → should fail
    const result = await exchangeOrder(order.id, { id: manager.id, role: "SUPERADMIN" }, {
      returnedItems: [],
      replacementItems: [{ productId: 2, quantity: 2 }],
    });

    expect(result.ok).toBe(false);
    // Order unchanged
    const unchanged = await getOrderById(order.id);
    expect(unchanged?.status).toBe("SHIPPED");
    // B stock unchanged
    const bStock = (await db.orm.public.Product.first({ id: 2 }))!.stockQuantity;
    expect(bStock).toBe(1);
  });

  it("records an immutable exchange event and exchange history includes snapshots", async () => {
    const manager = await createUser("SUPERADMIN", "admin", "Admin");
    const commercial = await createUser("COMMERCIAL", "commercial", "Commercial");
    await createProduct(1, "Produit A", "100.00");
    await createProduct(2, "Produit B", "200.00");

    const order = await placeOrder(commercial.id, [{ productId: 1, quantity: 2 }]);
    await setStatus(order.id, "SHIPPED");

    await exchangeOrder(order.id, { id: manager.id, role: "SUPERADMIN" }, {
      returnedItems: [{ productId: 1, quantity: 1, sellableQuantity: 1 }],
      replacementItems: [{ productId: 2, quantity: 1 }],
    });

    const refreshed = await getOrderById(order.id);
    expect(refreshed?.exchanges).toHaveLength(1);
    const exchange = refreshed!.exchanges![0];
    expect(exchange.previousStatus).toBe("SHIPPED");
    expect(exchange.nextStatus).toBe("PENDING");
    expect(exchange.actorId).toBe(manager.id);
    expect(Number(exchange.previousTotalAmount)).toBeCloseTo(200, 2);
    expect(exchange.returnedItems).toHaveLength(1);
    expect(exchange.returnedItems[0].returnedQuantity).toBe(1);
    expect(exchange.returnedItems[0].sellableQuantity).toBe(1);
    expect(exchange.replacementItems).toHaveLength(1);
    expect(exchange.replacementItems[0].productId).toBe(2);
  });

  it("supports repeated exchanges: each is auditable, order remains reusable", async () => {
    const manager = await createUser("SUPERADMIN", "admin", "Admin");
    const commercial = await createUser("COMMERCIAL", "commercial", "Commercial");
    await createProduct(1, "Produit A", "100.00");

    const order = await placeOrder(commercial.id, [{ productId: 1, quantity: 3 }]);
    await setStatus(order.id, "SHIPPED");

    // First exchange: return 1
    const ex1 = await exchangeOrder(order.id, { id: manager.id, role: "SUPERADMIN" }, {
      returnedItems: [{ productId: 1, quantity: 1, sellableQuantity: 0 }],
      replacementItems: [],
    });
    expect(ex1.ok).toBe(true);

    // Advance to SHIPPED again
    await setStatus(order.id, "SHIPPED");

    // Second exchange: return 1 more
    const ex2 = await exchangeOrder(order.id, { id: manager.id, role: "SUPERADMIN" }, {
      returnedItems: [{ productId: 1, quantity: 1, sellableQuantity: 0 }],
      replacementItems: [],
    });
    expect(ex2.ok).toBe(true);

    const refreshed = await getOrderById(order.id);
    // Two exchange events
    expect(refreshed?.exchanges).toHaveLength(2);
    // 1 unit remaining
    const lineA = refreshed!.items.find((item) => item.productId === 1);
    expect(lineA?.quantity).toBe(1);
  });

  it("requires explicit PENDING → CONFIRMED before exchange can proceed through workflow", async () => {
    const manager = await createUser("SUPERADMIN", "admin", "Admin");
    const commercial = await createUser("COMMERCIAL", "commercial", "Commercial");
    await createProduct(1, "Produit A", "100.00");

    const order = await placeOrder(commercial.id, [{ productId: 1, quantity: 1 }]);
    await setStatus(order.id, "SHIPPED");

    const result = await exchangeOrder(order.id, { id: manager.id, role: "SUPERADMIN" }, {
      returnedItems: [{ productId: 1, quantity: 1, sellableQuantity: 0 }],
      replacementItems: [],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.order.status).toBe("PENDING");

    // Cannot claim/prepare while still PENDING
    const claimResult = await claimOrder(order.id, manager.id);
    expect(claimResult.ok).toBe(false);

    // After explicit confirmation, preparation becomes possible
    const confirmResult = await confirmOrder(order.id, { id: manager.id, role: "SUPERADMIN" });
    expect(confirmResult.ok).toBe(true);
    const claimAfterConfirm = await claimOrder(order.id, manager.id);
    expect(claimAfterConfirm.ok).toBe(true);
  });

  it("returns not_found for an unknown order", async () => {
    const manager = await createUser("SUPERADMIN", "admin", "Admin");
    const result = await exchangeOrder(999999, { id: manager.id, role: "SUPERADMIN" }, {
      returnedItems: [],
      replacementItems: [{ productId: 1, quantity: 1 }],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_found");
  });

  it("cancellation of SHIPPED/DELIVERED does not restock items", async () => {
    const manager = await createUser("SUPERADMIN", "admin", "Admin");
    const commercial = await createUser("COMMERCIAL", "commercial", "Commercial");
    await createProduct(1, "Produit A", "100.00");

    const order = await placeOrder(commercial.id, [{ productId: 1, quantity: 2 }]);
    const stockAfterOrder = (await db.orm.public.Product.first({ id: 1 }))!.stockQuantity;

    await setStatus(order.id, "SHIPPED");
    await cancelOrder(order.id, { id: manager.id, role: "SUPERADMIN" });

    // Stock must not change after cancelling a shipped order
    const stockAfterCancel = (await db.orm.public.Product.first({ id: 1 }))!.stockQuantity;
    expect(stockAfterCancel).toBe(stockAfterOrder);
  });
});

describe("carrier return workflow (iteration 10.5)", () => {
  async function shipAnOrder(commercialId: number, productId: number, quantity = 2) {
    const order = await placeOrder(commercialId, [{ productId, quantity }]);
    await confirmOrder(order.id, { id: commercialId, role: "SUPERADMIN" });
    await claimOrder(order.id, commercialId);
    await markOrderReady(order.id, commercialId);
    await shipOrder(order.id, commercialId);
    return order;
  }

  it("full SHIPPED → CANCELLED_AFTER_SHIPMENT → RETURNED flow records both transitions and correct actors", async () => {
    const admin = await createUser("SUPERADMIN", "admin", "Admin");
    const commercial = await createUser("COMMERCIAL", "commercial", "Commercial");
    await createProduct(1, "Produit A", "100.00", 10);
    const order = await shipAnOrder(admin.id, 1, 2);

    // Step 1: client cancels
    const casResult = await cancelAfterShipment(order.id, { id: commercial.id, role: "COMMERCIAL" });
    expect(casResult.ok).toBe(false); // owning commercial is admin.id, not commercial.id
    expect((casResult as { reason: string }).reason).toBe("forbidden");

    const casResult2 = await cancelAfterShipment(order.id, { id: admin.id, role: "SUPERADMIN" });
    expect(casResult2.ok).toBe(true);
    if (!casResult2.ok) return;
    expect(casResult2.order.status).toBe("CANCELLED_AFTER_SHIPMENT");
    expect(casResult2.order.id).toBe(order.id);

    // Step 2: carrier returns parcel
    const rrResult = await receiveReturn(
      order.id,
      { id: admin.id, role: "SUPERADMIN" },
      { returnedItems: [{ productId: 1, returnedQuantity: 2, sellableQuantity: 1 }] }
    );
    expect(rrResult.ok).toBe(true);
    if (!rrResult.ok) return;
    expect(rrResult.order.status).toBe("RETURNED");
    expect(rrResult.order.id).toBe(order.id);

    // Original fields preserved
    expect(rrResult.order.customerName).toBe(casResult2.order.customerName);
    expect(rrResult.order.totalAmount).toBe(casResult2.order.totalAmount);
    expect(rrResult.order.items).toHaveLength(1);
  });

  it("cancelAfterShipment does NOT release stock", async () => {
    const admin = await createUser("SUPERADMIN", "admin", "Admin");
    await createProduct(1, "Produit A", "100.00", 10);
    const stockBefore = (await db.orm.public.Product.first({ id: 1 }))!.stockQuantity;
    const order = await shipAnOrder(admin.id, 1, 3);
    const stockAfterShip = (await db.orm.public.Product.first({ id: 1 }))!.stockQuantity;
    expect(stockAfterShip).toBe(stockBefore - 3);

    await cancelAfterShipment(order.id, { id: admin.id, role: "SUPERADMIN" });
    const stockAfterCAS = (await db.orm.public.Product.first({ id: 1 }))!.stockQuantity;
    expect(stockAfterCAS).toBe(stockAfterShip); // unchanged
  });

  it("receiveReturn restocks only the sellable quantity", async () => {
    const admin = await createUser("SUPERADMIN", "admin", "Admin");
    await createProduct(1, "Produit A", "100.00", 10);
    const stockAfterCreate = (await db.orm.public.Product.first({ id: 1 }))!.stockQuantity;
    const order = await shipAnOrder(admin.id, 1, 4);
    await cancelAfterShipment(order.id, { id: admin.id, role: "SUPERADMIN" });

    const stockBeforeReturn = (await db.orm.public.Product.first({ id: 1 }))!.stockQuantity;
    await receiveReturn(
      order.id,
      { id: admin.id, role: "SUPERADMIN" },
      { returnedItems: [{ productId: 1, returnedQuantity: 4, sellableQuantity: 2 }] }
    );
    const stockAfterReturn = (await db.orm.public.Product.first({ id: 1 }))!.stockQuantity;
    expect(stockAfterReturn).toBe(stockBeforeReturn + 2); // only 2 sellable units restored
    expect(stockAfterReturn).toBe(stockAfterCreate - 2); // net: 2 non-sellable lost
  });

  it("receiveReturn with 0 sellable does not restock anything", async () => {
    const admin = await createUser("SUPERADMIN", "admin", "Admin");
    await createProduct(1, "Produit A", "100.00", 5);
    const order = await shipAnOrder(admin.id, 1, 2);
    await cancelAfterShipment(order.id, { id: admin.id, role: "SUPERADMIN" });
    const stockBefore = (await db.orm.public.Product.first({ id: 1 }))!.stockQuantity;

    await receiveReturn(
      order.id,
      { id: admin.id, role: "SUPERADMIN" },
      { returnedItems: [{ productId: 1, returnedQuantity: 2, sellableQuantity: 0 }] }
    );
    const stockAfter = (await db.orm.public.Product.first({ id: 1 }))!.stockQuantity;
    expect(stockAfter).toBe(stockBefore); // no change
  });

  it("receiveReturn does not restock archived products", async () => {
    const admin = await createUser("SUPERADMIN", "admin", "Admin");
    await createProduct(1, "Produit A", "100.00", 5);
    const order = await shipAnOrder(admin.id, 1, 2);
    await cancelAfterShipment(order.id, { id: admin.id, role: "SUPERADMIN" });

    // Archive the product after the order was placed
    await db.orm.public.Product.where({ id: 1 }).updateAll({ archivedAt: new Date() });
    const stockBefore = (await db.orm.public.Product.first({ id: 1 }))!.stockQuantity;

    await receiveReturn(
      order.id,
      { id: admin.id, role: "SUPERADMIN" },
      { returnedItems: [{ productId: 1, returnedQuantity: 2, sellableQuantity: 2 }] }
    );
    const stockAfter = (await db.orm.public.Product.first({ id: 1 }))!.stockQuantity;
    expect(stockAfter).toBe(stockBefore); // archived product: no restock
  });

  it("duplicate receiveReturn returns conflict (409) and does not double-restock", async () => {
    const admin = await createUser("SUPERADMIN", "admin", "Admin");
    await createProduct(1, "Produit A", "100.00", 10);
    const order = await shipAnOrder(admin.id, 1, 2);
    await cancelAfterShipment(order.id, { id: admin.id, role: "SUPERADMIN" });

    const first = await receiveReturn(
      order.id,
      { id: admin.id, role: "SUPERADMIN" },
      { returnedItems: [{ productId: 1, returnedQuantity: 2, sellableQuantity: 2 }] }
    );
    expect(first.ok).toBe(true);
    const stockAfterFirst = (await db.orm.public.Product.first({ id: 1 }))!.stockQuantity;

    const second = await receiveReturn(
      order.id,
      { id: admin.id, role: "SUPERADMIN" },
      { returnedItems: [{ productId: 1, returnedQuantity: 2, sellableQuantity: 2 }] }
    );
    expect(second.ok).toBe(false);
    expect((second as { reason: string }).reason).toBe("conflict");
    const stockAfterSecond = (await db.orm.public.Product.first({ id: 1 }))!.stockQuantity;
    expect(stockAfterSecond).toBe(stockAfterFirst); // no double-restock
  });

  it("cancelAfterShipment requires SHIPPED status (409 on other statuses)", async () => {
    const admin = await createUser("SUPERADMIN", "admin", "Admin");
    await createProduct(1, "Produit A", "100.00", 5);
    const order = await placeOrder(admin.id, [{ productId: 1, quantity: 1 }]);

    // PENDING → not allowed
    expect((await cancelAfterShipment(order.id, { id: admin.id, role: "SUPERADMIN" })).ok).toBe(false);

    // After full flow: CANCELLED_AFTER_SHIPMENT → not allowed again
    await confirmOrder(order.id, { id: admin.id, role: "SUPERADMIN" });
    await claimOrder(order.id, admin.id);
    await markOrderReady(order.id, admin.id);
    await shipOrder(order.id, admin.id);
    await cancelAfterShipment(order.id, { id: admin.id, role: "SUPERADMIN" });
    expect((await cancelAfterShipment(order.id, { id: admin.id, role: "SUPERADMIN" })).ok).toBe(false);
  });

  it("receiveReturn rejects invalid quantities exceeding ordered quantity", async () => {
    const admin = await createUser("SUPERADMIN", "admin", "Admin");
    await createProduct(1, "Produit A", "100.00", 10);
    const order = await shipAnOrder(admin.id, 1, 2);
    await cancelAfterShipment(order.id, { id: admin.id, role: "SUPERADMIN" });

    const result = await receiveReturn(
      order.id,
      { id: admin.id, role: "SUPERADMIN" },
      { returnedItems: [{ productId: 1, returnedQuantity: 5, sellableQuantity: 1 }] } // 5 > 2 ordered
    );
    expect(result.ok).toBe(false);
    expect((result as { reason: string }).reason).toBe("invalid_quantities");
  });

  it("COMMERCIAL cannot receive a return (forbidden)", async () => {
    const admin = await createUser("SUPERADMIN", "admin", "Admin");
    const commercial = await createUser("COMMERCIAL", "commercial", "Commercial");
    await createProduct(1, "Produit A", "100.00", 5);
    const order = await shipAnOrder(admin.id, 1, 1);
    await cancelAfterShipment(order.id, { id: admin.id, role: "SUPERADMIN" });

    const result = await receiveReturn(
      order.id,
      { id: commercial.id, role: "COMMERCIAL" },
      { returnedItems: [{ productId: 1, returnedQuantity: 1, sellableQuantity: 1 }] }
    );
    expect(result.ok).toBe(false);
    expect((result as { reason: string }).reason).toBe("forbidden");
  });

  it("owning COMMERCIAL can record cancelAfterShipment but not for another commercial's order", async () => {
    const admin = await createUser("SUPERADMIN", "admin", "Admin");
    const commercial1 = await createUser("COMMERCIAL", "commercial1", "Commercial1");
    const commercial2 = await createUser("COMMERCIAL", "commercial2", "Commercial2");
    await createProduct(1, "Produit A", "100.00", 10);

    const order = await placeOrder(commercial1.id, [{ productId: 1, quantity: 1 }]);
    await confirmOrder(order.id, { id: admin.id, role: "SUPERADMIN" });
    await claimOrder(order.id, admin.id);
    await markOrderReady(order.id, admin.id);
    await shipOrder(order.id, admin.id);

    // commercial2 is not the owner and cannot record the client cancellation.
    expect((await cancelAfterShipment(order.id, { id: commercial2.id, role: "COMMERCIAL" })).ok).toBe(false);

    // The owning commercial can record the client cancellation.
    expect((await cancelAfterShipment(order.id, { id: commercial1.id, role: "COMMERCIAL" })).ok).toBe(true);
  });
});
