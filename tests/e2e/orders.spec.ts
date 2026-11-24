import { expect, request as playwrightRequest, test } from "@playwright/test";
import { hashPassword } from "@/lib/auth/password";
import { db } from "@/prisma/db";

const PASSWORD = "un-mot-de-passe-solide";

async function cleanDatabase() {
  await db.orm.public.Session.where((session) => session.id.gt(0)).deleteAll();
  await db.orm.public.AuthThrottle.where((throttle) => throttle.key.gt("")).deleteAll();
  await db.orm.public.OrderItem.where((item) => item.id.gt(0)).deleteAll();
  await db.orm.public.Order.where((order) => order.id.gt(0)).deleteAll();
  await db.orm.public.Product.where((product) => product.id.gt(0)).deleteAll();
  await db.orm.public.User.where((user) => user.id.gt(0)).deleteAll();
}

async function makeContext(username: string) {
  const context = await playwrightRequest.newContext({ baseURL: "http://127.0.0.1:3000" });
  const response = await context.post("/api/v1/auth/login", {
    data: { username, password: PASSWORD },
  });
  expect(response.status(), `login for ${username}`).toBe(200);
  return context;
}

test.describe("order workflow API", () => {
  test.beforeAll(async () => {
    test.setTimeout(120_000);
    await cleanDatabase();
    const passwordHash = await hashPassword(PASSWORD);

    const admin = await db.orm.public.User.create({
      name: "Administrateur",
      username: "admin",
      passwordHash,
      role: "SUPERADMIN",
    });
    await db.orm.public.User.create({
      name: "Commercial A",
      username: "commercial-a",
      passwordHash,
      role: "COMMERCIAL",
      createdById: admin.id,
    });
    await db.orm.public.User.create({
      name: "Commercial B",
      username: "commercial-b",
      passwordHash,
      role: "COMMERCIAL",
      createdById: admin.id,
    });

    await db.orm.public.Product.create({
      id: 7001,
      name: "Café Arabica 250g",
      price: "600.00",
      isAvailable: true,
      createdById: admin.id,
    });
    await db.orm.public.Product.create({
      id: 7002,
      name: "Thé Vert 100g",
      price: "500.00",
      isAvailable: true,
      createdById: admin.id,
    });
  });

  test.afterAll(async () => {
    await cleanDatabase();
  });

  test("commercial order lifecycle, role scoping, shipment and export", async () => {
    const [commercialA, commercialB, admin] = await Promise.all([
      makeContext("commercial-a"),
      makeContext("commercial-b"),
      makeContext("admin"),
    ]);

    try {
      // Validation and role guards on creation.
      const invalid = await commercialA.post("/api/v1/orders", {
        data: {
          items: [],
          customerName: "Amine Bensalem",
          customerPhone: "0550 12 34 56",
          wilaya: "Alger",
          commune: "Bab Ezzouar",
        },
      });
      expect(invalid.status()).toBe(422);

      const adminCreate = await admin.post("/api/v1/orders", {
        data: {
          items: [{ productId: 7001, quantity: 1 }],
          customerName: "Amine Bensalem",
          customerPhone: "0550 12 34 56",
          wilaya: "Alger",
          commune: "Bab Ezzouar",
        },
      });
      expect(adminCreate.status()).toBe(403);

      // Commercial A creates the order; prices/names come from the catalog.
      const created = await commercialA.post("/api/v1/orders", {
        data: {
          items: [
            { productId: 7001, quantity: 2, unitPrice: "0.01" },
            { productId: 7002, quantity: 1 },
          ],
          customerName: "Amine Bensalem",
          customerPhone: "0550 12 34 56",
          wilaya: "Alger",
          commune: "Bab Ezzouar",
          totalAmount: "1.00",
        },
      });
      expect(created.status()).toBe(201);
      const createdBody = await created.json();
      const order = createdBody.data;
      expect(order).toMatchObject({
        status: "CONFIRMED",
        totalAmount: "1700.00",
        customerName: "Amine Bensalem",
      });
      expect(order.items).toHaveLength(2);
      expect(
        order.items.find((item: { productId: number }) => item.productId === 7001)
      ).toMatchObject({ productName: "Café Arabica 250g", unitPrice: "600.00" });

      // Commercials cannot read each other's order; the owner can.
      expect((await commercialB.get(`/api/v1/orders/${order.id}`)).status()).toBe(404);
      expect((await commercialA.get(`/api/v1/orders/${order.id}`)).status()).toBe(200);
      expect((await admin.get(`/api/v1/orders/${order.id}`)).status()).toBe(200);

      // B claims the shared queue order; A can no longer claim or mark it ready.
      const claimed = await commercialB.patch(`/api/v1/orders/${order.id}/claim`);
      expect(claimed.status()).toBe(200);
      expect((await claimed.json()).data).toMatchObject({
        status: "PREPARING",
        preparedBy: { username: "commercial-b" },
      });
      expect((await commercialA.patch(`/api/v1/orders/${order.id}/claim`)).status()).toBe(409);
      expect((await commercialA.patch(`/api/v1/orders/${order.id}/ready`)).status()).toBe(403);

      const ready = await commercialB.patch(`/api/v1/orders/${order.id}/ready`);
      expect(ready.status()).toBe(200);
      expect((await ready.json()).data.status).toBe("READY");

      // Only admins can ship, and only READY orders.
      expect((await commercialA.patch(`/api/v1/orders/${order.id}/ship`)).status()).toBe(403);
      expect((await commercialB.patch(`/api/v1/orders/${order.id}/cancel`)).status()).toBe(403);
      expect((await admin.patch(`/api/v1/orders/${order.id}/ship`)).status()).toBe(200);
      expect((await admin.patch(`/api/v1/orders/${order.id}/ship`)).status()).toBe(409);

      // Listing is role-scoped.
      const aList = await commercialA.get("/api/v1/orders");
      expect(aList.status()).toBe(200);
      const aOrders = (await aList.json()).data;
      expect(aOrders.map((entry: { id: number }) => entry.id)).toEqual([order.id]);

      const bList = await commercialB.get("/api/v1/orders");
      expect((await bList.json()).data).toHaveLength(0);

      const adminList = await admin.get("/api/v1/orders?status=SHIPPED");
      expect(
        (await adminList.json()).data.some((entry: { id: number }) => entry.id === order.id)
      ).toBe(true);

      // Export accepts the same filters and streams an xlsx file.
      const exported = await admin.get("/api/v1/orders/export?status=SHIPPED&wilaya=alger");
      expect(exported.status()).toBe(200);
      expect(exported.headers()["content-type"]).toContain("spreadsheetml.sheet");
      expect(exported.headers()["content-disposition"]).toContain(".xlsx");
      const workbookBytes = await exported.body();
      expect(workbookBytes.byteLength).toBeGreaterThan(0);
      expect(workbookBytes.subarray(0, 2).toString("utf8")).toBe("PK");
      expect((await commercialA.get("/api/v1/orders/export")).status()).toBe(403);

      // Second order: bulk ship-ready ships only READY orders.
      const secondCreated = await commercialA.post("/api/v1/orders", {
        data: {
          items: [{ productId: 7002, quantity: 3 }],
          customerName: "Sofia Haddad",
          customerPhone: "0661 44 55 66",
          wilaya: "Oran",
          commune: "Es Senia",
        },
      });
      expect(secondCreated.status()).toBe(201);
      const second = (await secondCreated.json()).data;
      expect(second.totalAmount).toBe("1500.00");

      expect((await commercialB.patch(`/api/v1/orders/${second.id}/claim`)).status()).toBe(200);
      expect((await commercialB.patch(`/api/v1/orders/${second.id}/ready`)).status()).toBe(200);

      const bulk = await admin.post("/api/v1/orders/ship-ready");
      expect(bulk.status()).toBe(200);
      expect((await bulk.json()).data).toEqual({
        count: 1,
        shippedIds: [second.id],
      });
      expect((await commercialB.post("/api/v1/orders/ship-ready")).status()).toBe(403);
    } finally {
      await Promise.all([commercialA.dispose(), commercialB.dispose(), admin.dispose()]);
    }
  });

  test("unauthenticated order access is rejected", async () => {
    const anonymous = await playwrightRequest.newContext({ baseURL: "http://127.0.0.1:3000" });
    try {
      expect((await anonymous.get("/api/v1/orders")).status()).toBe(401);
      expect((await anonymous.get("/api/v1/orders/1")).status()).toBe(401);
      expect((await anonymous.patch("/api/v1/orders/1/claim")).status()).toBe(401);
    } finally {
      await anonymous.dispose();
    }
  });
});

