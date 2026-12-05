import { expect, request as playwrightRequest, test, type Page } from "@playwright/test";
import { hashPassword } from "@/lib/auth/password";
import { db } from "@/prisma/db";

const PASSWORD = "un-mot-de-passe-solide";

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

async function makeContext(username: string) {
  const context = await playwrightRequest.newContext({ baseURL: "http://127.0.0.1:3000" });
  const response = await context.post("/api/v1/auth/login", {
    data: { username, password: PASSWORD },
  });
  expect(response.status(), `login for ${username}`).toBe(200);
  return context;
}

async function loginInBrowser(page: Page, username: string) {
  await page.goto("/connexion");
  await page.getByLabel("Nom d'utilisateur").fill(username);
  await page.getByLabel("Mot de passe").fill(PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).not.toHaveURL(/\/connexion$/);
}

async function triggerNotificationRefetch(page: Page) {
  const responsePromise = page.waitForResponse(
    (res) =>
      res.url().includes("/api/v1/notifications") &&
      res.request().method() === "GET" &&
      res.status() === 200
  );
  await page.evaluate(() => {
    window.dispatchEvent(new Event("visibilitychange"));
  });
  await responsePromise;
}

test.describe("in-app notifications and toastify alerts", () => {
  let commercialAId = 0;
  const productId = 8101;

  test.beforeEach(async () => {
    await cleanDatabase();
    const passwordHash = await hashPassword(PASSWORD);

    const admin = await db.orm.public.User.create({
      name: "Super Admin",
      username: "admin",
      passwordHash,
      role: "SUPERADMIN",
    });

    const commA = await db.orm.public.User.create({
      name: "Commercial Alpha",
      username: "commercial-a",
      passwordHash,
      role: "COMMERCIAL",
      createdById: admin.id,
    });
    commercialAId = commA.id;

    await db.orm.public.User.create({
      name: "Commercial Beta",
      username: "commercial-b",
      passwordHash,
      role: "COMMERCIAL",
      createdById: admin.id,
    });

    await db.orm.public.User.create({
      name: "Order Manager",
      username: "order-manager",
      passwordHash,
      role: "ORDER_MANAGER",
      createdById: admin.id,
    });

    await db.orm.public.User.create({
      name: "Stock Manager",
      username: "stock-manager",
      passwordHash,
      role: "STOCK_MANAGER",
      createdById: admin.id,
    });

    await db.orm.public.Product.create({
      id: productId,
      reference: productId,
      name: "Huile Olive 1L",
      price: "1200.00",
      isAvailable: true,
      stockQuantity: 100,
      createdById: admin.id,
    });
  });

  test.afterAll(cleanDatabase);

  test("API auth, validation, and cross-user isolation", async () => {
    const anon = await playwrightRequest.newContext({ baseURL: "http://127.0.0.1:3000" });
    expect((await anon.get("/api/v1/notifications")).status()).toBe(401);
    await anon.dispose();

    const [adminCtx, commACtx, commBCtx] = await Promise.all([
      makeContext("admin"),
      makeContext("commercial-a"),
      makeContext("commercial-b"),
    ]);

    try {
      const createRes = await commACtx.post("/api/v1/orders", {
        data: {
          items: [{ productId, quantity: 2 }],
          customerName: "Yacine Test",
          customerPhone: "0550 11 22 33",
          wilaya: "Alger",
          commune: "Hydra",
        },
      });
      expect(createRes.status()).toBe(201);
      const createdOrder = (await createRes.json()).data as { id: number };

      const adminListRes = await adminCtx.get("/api/v1/notifications?limit=20");
      expect(adminListRes.status()).toBe(200);
      const adminPayload = await adminListRes.json();
      expect(adminPayload.unreadCount).toBe(1);
      expect(adminPayload.data).toHaveLength(1);
      expect(adminPayload.data[0].orderId).toBe(createdOrder.id);

      const notifId = adminPayload.data[0].id as number;
      expect((await adminCtx.patch("/api/v1/notifications/abc/read")).status()).toBe(400);
      expect((await commACtx.patch(`/api/v1/notifications/${notifId}/read`)).status()).toBe(404);
      const commBRes = await commBCtx.get("/api/v1/notifications");
      expect(commBRes.status()).toBe(200);
      expect(await commBRes.json()).toMatchObject({
        data: [],
        unreadCount: 0,
      });
    } finally {
      await Promise.all([adminCtx.dispose(), commACtx.dispose(), commBCtx.dispose()]);
    }
  });

  test("SUPERADMIN receives toastify popup, opens bell, marks read, and deep-links to order modal", async ({
    page,
  }) => {
    const initialFetch = page.waitForResponse(
      (res) =>
        res.url().includes("/api/v1/notifications") &&
        res.request().method() === "GET" &&
        res.status() === 200
    );
    await loginInBrowser(page, "admin");
    await initialFetch;

    const commACtx = await makeContext("commercial-a");
    try {
      const createRes = await commACtx.post("/api/v1/orders", {
        data: {
          items: [{ productId, quantity: 1 }],
          customerName: "Salima Client",
          customerPhone: "0551 22 33 44",
          wilaya: "Oran",
          commune: "Oran",
        },
      });
      expect(createRes.status()).toBe(201);
      const orderId = (await createRes.json()).data.id as number;

      await triggerNotificationRefetch(page);

      const toast = page.locator(".toastify.hirrocom-toast").first();
      await expect(toast).toBeVisible();
      await expect(toast).toContainText(`Nouvelle commande #${orderId}`);
      await expect(toast).toContainText("Salima Client");

      const bellButton = page
        .locator("#admin-navigation")
        .getByRole("button", { name: /Notifications \(1 non lue\)/i });
      await expect(bellButton).toBeVisible();
      await bellButton.click();

      const popover = page.getByRole("dialog", { name: "Centre de notifications" });
      await expect(popover).toBeVisible();
      await popover.getByRole("button", { name: new RegExp(`Nouvelle commande #${orderId}`) }).click();

      await expect(page).toHaveURL(new RegExp(`/admin/commandes\\?orderId=${orderId}$`));
      const detailDialog = page.getByRole("dialog", { name: new RegExp(`Commande #${orderId}`) });
      await expect(detailDialog).toBeVisible();
      await expect(detailDialog).toContainText("Salima Client");

      await expect(
        page.locator("#admin-navigation").getByRole("button", { name: /^Notifications$/i })
      ).toBeVisible();
    } finally {
      await commACtx.dispose();
    }
  });

  test("COMMERCIAL receives status, exchange, and carrier-return alerts; mark-all-read persists; non-recipient roles hide bell", async ({
    browser,
  }) => {
    const orderManagerPage = await browser.newPage();
    await loginInBrowser(orderManagerPage, "order-manager");
    await expect(orderManagerPage.getByRole("button", { name: /Notifications/i })).toHaveCount(0);
    await orderManagerPage.close();

    const commPage = await browser.newPage();
    const initialFetch = commPage.waitForResponse(
      (res) =>
        res.url().includes("/api/v1/notifications") &&
        res.request().method() === "GET" &&
        res.status() === 200
    );
    await loginInBrowser(commPage, "commercial-a");
    await initialFetch;

    const [omCtx, smCtx, commACtx] = await Promise.all([
      makeContext("order-manager"),
      makeContext("stock-manager"),
      makeContext("commercial-a"),
    ]);

    try {
      // Order manager creates order assigned to commercial-a -> commercial-a notified
      const createRes = await omCtx.post("/api/v1/orders", {
        data: {
          items: [{ productId, quantity: 2 }],
          commercialId: commercialAId,
          customerName: "Client Assigné",
          customerPhone: "0552 33 44 55",
          wilaya: "Blida",
          commune: "Blida",
        },
      });
      expect(createRes.status()).toBe(201);
      const orderId = (await createRes.json()).data.id as number;

      expect((await omCtx.patch(`/api/v1/orders/${orderId}/confirm`, { data: {} })).status()).toBe(200);
      expect((await smCtx.patch(`/api/v1/orders/${orderId}/claim`)).status()).toBe(200);
      expect((await smCtx.patch(`/api/v1/orders/${orderId}/ready`)).status()).toBe(200);
      expect((await omCtx.post("/api/v1/orders/ship-ready")).status()).toBe(200);
      expect(
        (
          await omCtx.post(`/api/v1/orders/${orderId}/exchange`, {
            data: {
              returnedItems: [{ productId, quantity: 1, sellableQuantity: 1 }],
              replacementItems: [],
            },
          })
        ).status()
      ).toBe(200);

      await triggerNotificationRefetch(commPage);

      await expect(commPage.locator(".toastify.hirrocom-toast").first()).toBeVisible();
      const bell = commPage
        .locator(".commercial-topbar-account")
        .getByRole("button", { name: /Notifications \(\d+ non lues\)/i });
      await expect(bell).toBeVisible();
      await bell.click();

      const popover = commPage.getByRole("dialog", { name: "Centre de notifications" });
      await expect(popover).toContainText(`Échange enregistré — Commande #${orderId}`);
      await expect(popover).toContainText(`Nouvelle commande attribuée #${orderId}`);

      await popover.getByRole("button", { name: "Tout marquer comme lu" }).click();
      await expect(
        commPage.locator(".commercial-topbar-account").getByRole("button", { name: /^Notifications$/i })
      ).toBeVisible();

      await commPage.reload();
      await expect(
        commPage.locator(".commercial-topbar-account").getByRole("button", { name: /^Notifications$/i })
      ).toBeVisible();

      // Post-shipment commercial cancellation + manager return receipt
      const o2Res = await commACtx.post("/api/v1/orders", {
        data: {
          items: [{ productId, quantity: 1 }],
          customerName: "Client Retour",
          customerPhone: "0553 44 55 66",
          wilaya: "Alger",
          commune: "Alger",
        },
      });
      const o2Id = (await o2Res.json()).data.id as number;
      await omCtx.patch(`/api/v1/orders/${o2Id}/confirm`, { data: {} });
      await smCtx.patch(`/api/v1/orders/${o2Id}/claim`);
      await smCtx.patch(`/api/v1/orders/${o2Id}/ready`);
      await smCtx.patch(`/api/v1/orders/${o2Id}/ship`);
      expect((await commACtx.patch(`/api/v1/orders/${o2Id}/cancel-after-shipment`)).status()).toBe(200);
      expect(
        (
          await smCtx.post(`/api/v1/orders/${o2Id}/receive-return`, {
            data: { returnedItems: [{ productId, returnedQuantity: 1, sellableQuantity: 1 }] },
          })
        ).status()
      ).toBe(200);

      await triggerNotificationRefetch(commPage);
      await expect(commPage.locator(".toastify.hirrocom-toast", { hasText: "Retournée" }).first()).toBeVisible();
    } finally {
      await commPage.close();
      await Promise.all([omCtx.dispose(), smCtx.dispose(), commACtx.dispose()]);
    }
  });

  test("mobile headers expose NotificationBell cleanly without horizontal overflow", async ({
    browser,
  }) => {
    const commACtx = await makeContext("commercial-a");
    try {
      await commACtx.post("/api/v1/orders", {
        data: {
          items: [{ productId, quantity: 1 }],
          customerName: "Client Mobile",
          customerPhone: "0554 55 66 77",
          wilaya: "Alger",
          commune: "Alger",
        },
      });
    } finally {
      await commACtx.dispose();
    }

    const mobilePage = await browser.newPage({ viewport: { width: 390, height: 844 } });
    try {
      await loginInBrowser(mobilePage, "admin");
      const mobileBell = mobilePage
        .locator(".admin-mobile-header")
        .getByRole("button", { name: /Notifications \(1 non lue\)/i });
      await expect(mobileBell).toBeVisible();
      await mobileBell.click();
      const notificationDialog = mobilePage.getByRole("dialog", {
        name: "Centre de notifications",
      });
      await expect(notificationDialog).toBeVisible();

      await mobilePage.setViewportSize({ width: 320, height: 640 });
      const dialogBounds = await notificationDialog.boundingBox();
      expect(dialogBounds).not.toBeNull();
      expect(dialogBounds!.x).toBeGreaterThanOrEqual(0);
      expect(dialogBounds!.x + dialogBounds!.width).toBeLessThanOrEqual(320);

      const overflow = await mobilePage.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(overflow).toBe(false);

      await mobilePage.getByRole("button", { name: "Ouvrir le menu" }).click();
      const sidebarBell = mobilePage
        .locator("#admin-navigation")
        .getByRole("button", { name: /Notifications/i });
      await sidebarBell.click();
      const sidebarDialog = mobilePage.getByRole("dialog", {
        name: "Centre de notifications",
      });
      await expect(sidebarDialog).toBeVisible();
      const sidebarDialogBounds = await sidebarDialog.boundingBox();
      expect(sidebarDialogBounds).not.toBeNull();
      expect(sidebarDialogBounds!.x).toBeGreaterThanOrEqual(0);
      expect(sidebarDialogBounds!.x + sidebarDialogBounds!.width).toBeLessThanOrEqual(320);
    } finally {
      await mobilePage.close();
    }
  });
});
