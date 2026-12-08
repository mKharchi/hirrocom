import { expect, request as playwrightRequest, test, type Page } from "@playwright/test";
import { hashPassword } from "@/lib/auth/password";
import { db } from "@/prisma/db";

const PASSWORD = "un-mot-de-passe-solide";

async function cleanDatabase() {
  await db.orm.public.Notification.where((n) => n.id.gt(0)).deleteAll();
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

async function loginInBrowser(page: Page, username: string) {
  await page.goto("/connexion");
  await page.getByLabel("Nom d'utilisateur").fill(username);
  await page.getByLabel("Mot de passe").fill(PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).not.toHaveURL(/\/connexion$/);
}

test.describe("order workflow API and manager order creation", () => {
  let adminId = 0;
  let commercialAId = 0;
  let stockManagerId = 0;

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
    adminId = admin.id;

    const commA = await db.orm.public.User.create({
      name: "Commercial A",
      username: "commercial-a",
      passwordHash,
      role: "COMMERCIAL",
      createdById: admin.id,
    });
    commercialAId = commA.id;

    await db.orm.public.User.create({
      name: "Commercial B",
      username: "commercial-b",
      passwordHash,
      role: "COMMERCIAL",
      createdById: admin.id,
    });
    await db.orm.public.User.create({
      name: "Gestionnaire Commandes",
      username: "order-manager",
      passwordHash,
      role: "ORDER_MANAGER",
      createdById: admin.id,
    });
    const sm = await db.orm.public.User.create({
      name: "Gestionnaire Stock",
      username: "stock-manager",
      passwordHash,
      role: "STOCK_MANAGER",
      createdById: admin.id,
    });
    stockManagerId = sm.id;

    await db.orm.public.Product.create({
      id: 7001,
      reference: 7001,
      name: "Café Arabica 250g",
      price: "600.00",
      isAvailable: true,
      stockQuantity: 100,
      createdById: admin.id,
    });
    await db.orm.public.Product.create({
      id: 7002,
      reference: 7002,
      name: "Thé Vert 100g",
      price: "500.00",
      isAvailable: true,
      stockQuantity: 100,
      createdById: admin.id,
    });
    await db.orm.public.Product.create({
      id: 7003,
      reference: 7003,
      name: "SucreRupture 1kg",
      price: "150.00",
      isAvailable: false,
      stockQuantity: 0,
      createdById: admin.id,
    });
  });

  test.afterAll(async () => {
    await cleanDatabase();
  });

  test("commercial order lifecycle, role scoping, superadmin self-ownership, shipment and export", async () => {
    const [commercialA, commercialB, admin, orderManager, stockManager] = await Promise.all([
      makeContext("commercial-a"),
      makeContext("commercial-b"),
      makeContext("admin"),
      makeContext("order-manager"),
      makeContext("stock-manager"),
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

      // STOCK_MANAGER cannot create orders (403).
      const stockCreate = await stockManager.post("/api/v1/orders", {
        data: {
          items: [{ productId: 7001, quantity: 1 }],
          commercialId: commercialAId,
          customerName: "Amine Bensalem",
          customerPhone: "0550 12 34 56",
          wilaya: "Alger",
          commune: "Bab Ezzouar",
        },
      });
      expect(stockCreate.status()).toBe(403);

      // ORDER_MANAGER must specify a valid COMMERCIAL (422 if omitted or non-commercial).
      const omMissingCommercial = await orderManager.post("/api/v1/orders", {
        data: {
          items: [{ productId: 7001, quantity: 1 }],
          customerName: "Amine Bensalem",
          customerPhone: "0550 12 34 56",
          wilaya: "Alger",
          commune: "Bab Ezzouar",
        },
      });
      expect(omMissingCommercial.status()).toBe(422);

      // SUPERADMIN omitting commercialId self-assigns as responsible owner (201).
      const superadminSelf = await admin.post("/api/v1/orders", {
        data: {
          items: [{ productId: 7001, quantity: 1 }],
          customerName: "Client Direct Admin",
          customerPhone: "0550 99 88 77",
          wilaya: "Alger",
          commune: "Hydra",
        },
      });
      expect(superadminSelf.status()).toBe(201);
      const superadminOrder = (await superadminSelf.json()).data;
      expect(superadminOrder.commercialId).toBe(adminId);
      expect(superadminOrder.commercial).toMatchObject({ id: adminId, name: "Administrateur" });

      // Superadmin-owned order is NOT leaked into commercials' private lists.
      const commAListBefore = (await (await commercialA.get("/api/v1/orders")).json()).data;
      expect(commAListBefore.some((o: { id: number }) => o.id === superadminOrder.id)).toBe(false);

      // SUPERADMIN delegating to valid COMMERCIAL succeeds (201), invalid ID fails (422).
      const superadminDelegated = await admin.post("/api/v1/orders", {
        data: {
          items: [{ productId: 7002, quantity: 1 }],
          commercialId: commercialAId,
          customerName: "Client Délégué",
          customerPhone: "0550 11 22 33",
          wilaya: "Alger",
          commune: "Kouba",
          notes: "Commande créée par un gestionnaire\nNe pas confirmer automatiquement",
        },
      });
      expect(superadminDelegated.status()).toBe(201);
      expect((await superadminDelegated.json()).data).toMatchObject({
        commercialId: commercialAId,
        status: "PENDING",
        notes: "Commande créée par un gestionnaire\nNe pas confirmer automatiquement",
      });

      const superadminInvalidOwner = await admin.post("/api/v1/orders", {
        data: {
          items: [{ productId: 7002, quantity: 1 }],
          commercialId: stockManagerId,
          customerName: "Client Invalide",
          customerPhone: "0550 11 22 33",
          wilaya: "Alger",
          commune: "Kouba",
        },
      });
      expect(superadminInvalidOwner.status()).toBe(422);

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
          notes: "Livrer rapidement\nAppeler avant le passage",
          totalAmount: "1.00",
        },
      });
      expect(created.status()).toBe(201);
      const createdBody = await created.json();
      const order = createdBody.data;
      expect(order).toMatchObject({
        status: "PENDING",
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

      expect((await commercialA.patch(`/api/v1/orders/${order.id}/notes`, {
        data: { notes: "Interdit aux commerciaux" },
      })).status()).toBe(403);
      const editedNotes = await orderManager.patch(`/api/v1/orders/${order.id}/notes`, {
        data: { notes: "Livrer rapidement\nAppeler avant le passage" },
      });
      expect(editedNotes.status()).toBe(200);

      // Commercials cannot claim preparation; managers claim and mark orders ready.
      const confirmation = await orderManager.patch(`/api/v1/orders/${order.id}/confirm`, {
        data: {},
      });
      expect(confirmation.status()).toBe(200);
      expect((await confirmation.json()).data.notes).toBe("Livrer rapidement\nAppeler avant le passage");
      expect((await commercialB.patch(`/api/v1/orders/${order.id}/claim`)).status()).toBe(403);
      const claimed = await stockManager.patch(`/api/v1/orders/${order.id}/claim`);
      expect(claimed.status()).toBe(200);
      expect((await claimed.json()).data).toMatchObject({
        status: "PREPARING",
        preparedBy: { username: "stock-manager" },
      });
      expect((await orderManager.patch(`/api/v1/orders/${order.id}/claim`)).status()).toBe(409);
      expect((await orderManager.patch(`/api/v1/orders/${order.id}/ready`)).status()).toBe(403);

      const ready = await stockManager.patch(`/api/v1/orders/${order.id}/ready`);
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
      expect(aOrders.some((entry: { id: number }) => entry.id === order.id)).toBe(true);
      expect(aOrders.some((entry: { id: number }) => entry.id === superadminOrder.id)).toBe(false);

      const bList = await commercialB.get("/api/v1/orders");
      expect((await bList.json()).data).toHaveLength(0);

      const adminList = await admin.get("/api/v1/orders?status=SHIPPED");
      expect(
        (await adminList.json()).data.some((entry: { id: number }) => entry.id === order.id)
      ).toBe(true);
      const notesSearch = await admin.get("/api/v1/orders?search=Livrer%20rapidement");
      expect((await notesSearch.json()).data.map((entry: { id: number }) => entry.id)).toContain(order.id);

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

      expect((await orderManager.patch(`/api/v1/orders/${second.id}/confirm`, { data: {} })).status()).toBe(200);
      expect((await stockManager.patch(`/api/v1/orders/${second.id}/claim`)).status()).toBe(200);
      expect((await stockManager.patch(`/api/v1/orders/${second.id}/ready`)).status()).toBe(200);

      const bulk = await admin.post("/api/v1/orders/ship-ready");
      expect(bulk.status()).toBe(200);
      expect((await bulk.json()).data).toEqual({
        count: 1,
        shippedIds: [second.id],
      });
      expect((await commercialB.post("/api/v1/orders/ship-ready")).status()).toBe(403);
    } finally {
      await Promise.all([
        commercialA.dispose(),
        commercialB.dispose(),
        admin.dispose(),
        orderManager.dispose(),
        stockManager.dispose(),
      ]);
    }
  });

  test("superadmin catalogue-and-cart order creation UI, conflict preservation, and small-screen layout", async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const page = await context.newPage();

    try {
      await loginInBrowser(page, "admin");
      await page.goto("/admin/commandes");

      await page.getByRole("button", { name: "+ Nouvelle commande" }).click();
      const dialog = page.getByRole("dialog", { name: "Nouvelle commande" });
      await expect(dialog).toBeVisible();

      // Unavailable products are not rendered as selectable cards; available ones have accessible icon buttons.
      await expect(dialog.getByText("SucreRupture 1kg")).toHaveCount(0);
      const addCafeButton = dialog.getByRole("button", {
        name: "Ajouter Café Arabica 250g au panier",
      });
      await expect(addCafeButton).toBeVisible();

      // Clicking add increments cart count and line quantity; decrementing from 1 removes line.
      await addCafeButton.click();
      await addCafeButton.click();
      await expect(dialog.getByRole("heading", { name: /Panier\s*2\s*articles/ })).toBeVisible();
      await expect(dialog.getByLabel("Quantité de Café Arabica 250g", { exact: true })).toHaveValue("2");
      await expect(dialog.getByText(/Sous-total estimé/)).toBeVisible();

      await dialog.getByRole("button", { name: "Diminuer la quantité de Café Arabica 250g" }).click();
      await expect(dialog.getByLabel("Quantité de Café Arabica 250g", { exact: true })).toHaveValue("1");

      // Also verify decrementing from 1 removes the line cleanly.
      await dialog.getByRole("button", { name: "Retirer Café Arabica 250g du panier" }).click();
      await expect(dialog.getByRole("heading", { name: /Panier\s*0\s*article/ })).toBeVisible();
      await addCafeButton.click();
      await expect(dialog.getByLabel("Quantité de Café Arabica 250g", { exact: true })).toHaveValue("1");

      // Superadmin defaults owner to self ("Moi-même (Superadmin)") without requiring commercial selection.
      const ownerSelect = dialog.getByLabel("Responsable de la commande");
      await expect(ownerSelect).toHaveValue("");
      await expect(ownerSelect.locator("option[value='']")).toHaveText("Moi-même (Superadmin)");

      await dialog.getByLabel("Nom du client").fill("Nadia Mansouri");
      await dialog.getByLabel("Téléphone").fill("0550 22 33 44");
      await dialog.getByLabel("Wilaya").selectOption("Oran");
      await dialog.getByLabel("Commune").selectOption("Bir El Djir");

      // Reduction defaults to 0 and validates against subtotal like the commercial form.
      const reductionField = dialog.getByLabel("Réduction commerciale DA");
      await expect(reductionField).toHaveValue("0");
      await reductionField.fill("900");
      await expect(dialog.getByRole("alert")).toContainText("sous-total");
      await reductionField.fill("100");
      await expect(dialog.getByText(/Total à payer/)).toBeVisible();
      await expect(dialog.getByText("500,00 DA").first()).toBeVisible();

      // Mock a 409 conflict once to verify form/cart preservation + product refetch.
      let conflictTriggered = false;
      let refetchedProductsAfterConflict = false;
      await page.route("**/api/v1/orders", async (route) => {
        if (!conflictTriggered && route.request().method() === "POST") {
          conflictTriggered = true;
          await route.fulfill({
            status: 409,
            contentType: "application/json",
            body: JSON.stringify({
              error: {
                message: "Un ou plusieurs produits ne sont plus disponibles.",
                details: { productIds: [7001] },
              },
            }),
          });
          return;
        }
        await route.continue();
      });

      const productRefetchPromise = page.waitForResponse(
        (res) => res.url().includes("/api/v1/products") && res.status() === 200
      );
      await dialog.getByRole("button", { name: "Créer la commande" }).click();
      await productRefetchPromise;
      refetchedProductsAfterConflict = true;

      expect(conflictTriggered).toBe(true);
      expect(refetchedProductsAfterConflict).toBe(true);
      await expect(dialog.getByRole("alert")).toContainText("Café Arabica 250g");
      await expect(dialog.getByLabel("Nom du client")).toHaveValue("Nadia Mansouri");
      await expect(dialog.getByLabel("Quantité de Café Arabica 250g", { exact: true })).toHaveValue("1");

      // Submit again cleanly (route now continues to real backend).
      await dialog.getByRole("button", { name: "Créer la commande" }).click();
      await expect(dialog).toBeHidden();
      await page.unroute("**/api/v1/orders");

      const nadiaCard = page.locator(".admin-order-card", { hasText: "Nadia Mansouri" }).first();
      await expect(nadiaCard).toBeVisible();
      await expect(nadiaCard).toContainText("Administrateur");
      await expect(nadiaCard).toContainText("500,00 DA");

      await nadiaCard.getByRole("button", { name: "Détail" }).click();
      const detailDialog = page.getByRole("dialog", { name: /Commande #/ });
      await expect(detailDialog).toBeVisible();
      await expect(detailDialog).toContainText("Responsable");
      await expect(detailDialog).toContainText("Administrateur");
      await expect(detailDialog).toContainText("Sous-total");
      await expect(detailDialog).toContainText("600,00 DA");
      await expect(detailDialog).toContainText("−100,00 DA");
      await expect(detailDialog).toContainText("500,00 DA");
      await detailDialog.getByRole("button", { name: "Fermer" }).click();
      await expect(detailDialog).toBeHidden();

      // Verify small-screen layout at 320px keeps modal, catalogue, and cart reachable with no horizontal overflow.
      await page.setViewportSize({ width: 320, height: 700 });
      await page.getByRole("button", { name: "+ Nouvelle commande" }).click();
      await expect(dialog).toBeVisible();
      await dialog
        .getByRole("button", { name: "Ajouter Thé Vert 100g au panier" })
        .click();
      const submitBtn = dialog.getByRole("button", { name: "Créer la commande" });
      await submitBtn.scrollIntoViewIfNeeded();
      await expect(submitBtn).toBeVisible();

      const hasHorizontalOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      );
      expect(hasHorizontalOverflow).toBe(false);
    } finally {
      await context.close();
    }
  });

  test("order manager requires commercial while stock manager has no order creation button", async ({
    browser,
  }) => {
    const omContext = await browser.newContext();
    const omPage = await omContext.newPage();

    try {
      await loginInBrowser(omPage, "order-manager");
      await omPage.goto("/admin/commandes");

      await omPage.getByRole("button", { name: "+ Nouvelle commande" }).click();
      const dialog = omPage.getByRole("dialog", { name: "Nouvelle commande" });
      await expect(dialog).toBeVisible();

      await dialog.getByRole("button", { name: "Ajouter Café Arabica 250g au panier" }).click();
      await dialog.getByLabel("Nom du client").fill("Karim Ziani");
      await dialog.getByLabel("Téléphone").fill("0661 12 34 56");
      await dialog.getByLabel("Wilaya").selectOption("Blida");
      await dialog.getByLabel("Commune").selectOption("Boufarik");

      // Submitting without choosing a commercial fails validation while keeping entered fields.
      await dialog.getByRole("button", { name: "Créer la commande" }).click();
      await expect(dialog.getByRole("alert")).toContainText("commercial");
      await expect(dialog.getByLabel("Nom du client")).toHaveValue("Karim Ziani");
      await expect(dialog.getByLabel("Quantité de Café Arabica 250g", { exact: true })).toHaveValue("1");

      // Selecting a commercial submits cleanly.
      await dialog.getByLabel("Commercial responsable").selectOption(String(commercialAId));
      await dialog.getByRole("button", { name: "Créer la commande" }).click();
      await expect(dialog).toBeHidden();
      await expect(omPage.getByText("Karim Ziani").first()).toBeVisible();
    } finally {
      await omContext.close();
    }

    const smContext = await browser.newContext();
    const smPage = await smContext.newPage();
    try {
      await loginInBrowser(smPage, "stock-manager");
      await smPage.goto("/admin/commandes");
      await expect(smPage.getByRole("button", { name: "+ Nouvelle commande" })).toHaveCount(0);
    } finally {
      await smContext.close();
    }
  });

  test("carrier-return workflow records client cancellation, inspection, and commercial read-only history", async ({ browser }) => {
    test.setTimeout(120_000);
    const [commercialApi, adminApi, stockApi] = await Promise.all([
      makeContext("commercial-a"),
      makeContext("admin"),
      makeContext("stock-manager"),
    ]);

    try {
      const created = await commercialApi.post("/api/v1/orders", {
        data: {
          items: [{ productId: 7001, quantity: 3 }],
          notes: "Note privée de la commande",
          customerName: "Retour transporteur",
          customerPhone: "0550 11 22 33",
          wilaya: "Alger",
          commune: "Bab Ezzouar",
        },
      });
      expect(created.status()).toBe(201);
      const order = (await created.json()).data as { id: number };

      expect((await adminApi.patch(`/api/v1/orders/${order.id}/confirm`)).status()).toBe(200);
      expect((await stockApi.patch(`/api/v1/orders/${order.id}/claim`)).status()).toBe(200);
      expect((await stockApi.patch(`/api/v1/orders/${order.id}/ready`)).status()).toBe(200);
      expect((await adminApi.patch(`/api/v1/orders/${order.id}/ship`)).status()).toBe(200);
      const stockAfterShipment = (await db.orm.public.Product.first({ id: 7001 }))!.stockQuantity;

      const commercialContext = await browser.newContext();
      const commercialPage = await commercialContext.newPage();
      try {
        await loginInBrowser(commercialPage, "commercial-a");
        await commercialPage.goto("/commercial/commandes");
        const row = commercialPage.getByRole("row").filter({ hasText: `#${order.id}` });
        await expect(row).toContainText("Expédiée");
        await expect(row.getByRole("button", { name: "Annulation client" })).toBeVisible();
        await expect(row.getByRole("button", { name: "Annuler", exact: true })).toHaveCount(0);
        await row.getByRole("button", { name: "Détail" }).click();
        const detail = commercialPage.getByRole("dialog", { name: `Détail de la commande #${order.id}` });
        await detail.getByRole("button", { name: "Annulation client" }).click();
        const confirmation = commercialPage.getByRole("dialog").filter({
          hasText: `Annulation client — Commande #${order.id}`,
        });
        await expect(confirmation).toContainText(`Annulation client — Commande #${order.id}`);
        await expect(confirmation.locator("xpath=..")).toHaveCSS("z-index", "2147483647");
        await expect(detail.locator("xpath=..")).toHaveCSS("z-index", "100");
        await confirmation.getByRole("button", { name: "Enregistrer l’annulation client" }).click();
        await expect(row).toContainText("Annulée après expédition");
      } finally {
        await commercialContext.close();
      }

      expect((await db.orm.public.Product.first({ id: 7001 }))!.stockQuantity).toBe(stockAfterShipment);

      const adminContext = await browser.newContext();
      const adminPage = await adminContext.newPage();
      try {
        await loginInBrowser(adminPage, "admin");
        await adminPage.goto("/admin/commandes");
        await adminPage.getByLabel("Filtrer par statut").selectOption("CANCELLED_AFTER_SHIPMENT");
        const orderCard = adminPage.locator(".admin-order-card").filter({ hasText: `Commande #${order.id}` });
        await expect(orderCard).toContainText("Annulée après expédition");
        await orderCard.getByRole("button", { name: "Réceptionner" }).click();
        const receipt = adminPage.getByRole("dialog", { name: new RegExp(`Réceptionner le retour.*${order.id}`) });
        await receipt.getByLabel("Quantité reçue Café Arabica 250g").fill("3");
        await receipt.getByLabel("Quantité vendable Café Arabica 250g").fill("1");
        await receipt.getByLabel("Note interne (facultatif)").fill("Colis partiellement abîmé");
        await receipt.getByRole("button", { name: "Vérifier et confirmer →" }).click();
        await expect(receipt).toContainText("1 remis en stock");
        await receipt.getByRole("button", { name: "Confirmer la réception" }).click();
        await expect(orderCard).toContainText("Retournée");
      } finally {
        await adminContext.close();
      }

      expect((await db.orm.public.Product.first({ id: 7001 }))!.stockQuantity).toBe(stockAfterShipment + 1);
      const duplicateReceipt = await adminApi.post(`/api/v1/orders/${order.id}/receive-return`, {
        data: { returnedItems: [{ productId: 7001, returnedQuantity: 3, sellableQuantity: 1 }] },
      });
      expect(duplicateReceipt.status()).toBe(409);

      const returnedCommercialContext = await browser.newContext();
      const returnedCommercialPage = await returnedCommercialContext.newPage();
      try {
        await loginInBrowser(returnedCommercialPage, "commercial-a");
        await returnedCommercialPage.goto("/commercial/commandes");
        await returnedCommercialPage.getByLabel("Filtrer par statut").selectOption("RETURNED");
        const row = returnedCommercialPage.getByRole("row").filter({ hasText: `#${order.id}` });
        await expect(row).toContainText("Retournée");
        await row.getByRole("button", { name: "Détail" }).click();
        const detail = returnedCommercialPage.getByRole("dialog", { name: `Détail de la commande #${order.id}` });
        await expect(detail).toContainText("Retours transporteur");
        await expect(detail).toContainText("1 remis en stock");
        await expect(detail).toContainText("Colis partiellement abîmé");
        await expect(detail.getByText("Note privée de la commande")).toHaveCount(0);
        await expect(detail.locator("dt", { hasText: "Notes" })).toHaveCount(0);
        await expect(detail.getByRole("button", { name: /Réceptionner|Annulation client/ })).toHaveCount(0);
      } finally {
        await returnedCommercialContext.close();
      }
    } finally {
      await commercialApi.dispose();
      await adminApi.dispose();
      await stockApi.dispose();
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

