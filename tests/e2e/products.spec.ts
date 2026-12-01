import { expect, request as playwrightRequest, test, type Page } from "@playwright/test";
import { db } from "@/prisma/db";
import { hashPassword } from "@/lib/auth/password";

function visibleProductItem(page: Page, pattern: string | RegExp) {
  return page
    .locator(".table-desktop-view tbody tr:visible, .table-cards-view .table-card:visible")
    .filter({ hasText: pattern });
}

const admin = { username: "admin", password: "un-mot-de-passe-solide" };
const commercial = { username: "commercial", password: "un-mot-de-passe-solide" };

test.beforeAll(async () => {
  await db.orm.public.Session.where((session) => session.id.gt(0)).deleteAll();
  await db.orm.public.AuthThrottle.where((throttle) => throttle.key.gt("")).deleteAll();
  await db.orm.public.OrderStatusHistory.where((history) => history.id.gt(0)).deleteAll();
  await db.orm.public.OrderItem.where((item) => item.id.gt(0)).deleteAll();
  await db.orm.public.Order.where((order) => order.id.gt(0)).deleteAll();
  await db.orm.public.Product.where((product) => product.id.gt(0)).deleteAll();
  await db.orm.public.User.where((user) => user.id.gt(0)).deleteAll();

  const hash = await hashPassword(admin.password);
  const adminUser = await db.orm.public.User.create({
    name: "Administrateur",
    username: admin.username,
    passwordHash: hash,
    role: "SUPERADMIN",
  });

  await db.orm.public.User.create({
    name: "Commercial Ventes",
    username: commercial.username,
    passwordHash: hash,
    role: "COMMERCIAL",
    createdById: adminUser.id,
  });
});

test.afterAll(async () => {
  await db.orm.public.Session.where((session) => session.id.gt(0)).deleteAll();
  await db.orm.public.AuthThrottle.where((throttle) => throttle.key.gt("")).deleteAll();
  await db.orm.public.OrderStatusHistory.where((history) => history.id.gt(0)).deleteAll();
  await db.orm.public.OrderItem.where((item) => item.id.gt(0)).deleteAll();
  await db.orm.public.Order.where((order) => order.id.gt(0)).deleteAll();
  await db.orm.public.Product.where((product) => product.id.gt(0)).deleteAll();
  await db.orm.public.User.where((user) => user.id.gt(0)).deleteAll();
});

test("admin product creation, availability toggle, and list display", async ({ page }) => {
  await page.goto("/connexion");
  await page.getByLabel("Nom d'utilisateur").fill(admin.username);
  await page.getByLabel("Mot de passe").fill(admin.password);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/admin\/utilisateurs$/);

  // Navigate via tab to Products
  await page.getByRole("link", { name: "Catalogue Produits" }).click();
  await expect(page).toHaveURL(/\/admin\/produits$/);

  await page.getByRole("button", { name: "+ Ajouter un produit" }).click();
  const productDialog = page.getByRole("dialog", { name: "Ajouter un produit" });
  await productDialog.getByLabel("Référence du produit").fill("501");
  await productDialog.getByLabel("Nom du produit").fill("Café Moka 500g");
  await productDialog.getByLabel("Prix unitaire (DA)").fill("750.00");
  await productDialog.getByLabel("Quantité en stock").fill("10");
  await productDialog.getByRole("button", { name: "Créer le produit" }).click();

  // Verify product appears in table
  await expect(page.getByRole("cell", { name: "#501" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Café Moka 500g", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "750,00 DA" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Disponible" })).toBeVisible();

  // Create an order directly from the product catalog using its shared cart flow.
  await page.getByRole("button", { name: "Créer une commande" }).click();
  const orderDialog = page.getByRole("dialog", { name: "Nouvelle commande" });
  await orderDialog.getByRole("button", { name: "Ajouter Café Moka 500g au panier" }).click();
  await expect(orderDialog.getByRole("complementary", { name: "Panier de commande" }))
    .toContainText("Café Moka 500g");
  await orderDialog.getByLabel("Nom du client").fill("Client Catalogue");
  await orderDialog.getByLabel("Téléphone").fill("0550123456");
  await orderDialog.getByLabel("Wilaya").selectOption({ label: "Blida" });
  await orderDialog.getByLabel("Commune").selectOption({ label: "Blida" });
  await orderDialog.getByRole("button", { name: "Créer la commande" }).click();
  await expect(page.getByRole("status")).toContainText("créée avec succès.");

  // Toggle availability
  const row501 = page.getByRole("row", { name: /#501/ });
  await row501.getByRole("button", { name: "Désactiver" }).click();
  await expect(row501.getByText("Indisponible")).toBeVisible();
  await expect(row501.getByRole("button", { name: "Activer" })).toBeVisible();
});

test("commercial can consult catalog and is denied access to admin products", async ({ page }) => {
  await page.goto("/connexion");
  await page.getByLabel("Nom d'utilisateur").fill(commercial.username);
  await page.getByLabel("Mot de passe").fill(commercial.password);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/commercial$/);

  // Verify catalog shows product created earlier
  await expect(page.getByText("Catalogue des produits")).toBeVisible();
  await expect(page.getByText("Café Moka 500g")).toBeVisible();
  await expect(page.getByText("750,00 DA")).toBeVisible();

  // Test search
  const searchInput = page.getByRole("searchbox", { name: "Rechercher dans le catalogue" });
  await searchInput.fill("Moka");
  await expect(page.getByText("Café Moka 500g")).toBeVisible();

  // Attempt to access admin products page directly
  await page.goto("/admin/produits");
  await expect(page).toHaveURL(/\/commercial$/);
});

test("REST product API permissions", async ({ request }) => {
  // Login as commercial
  const commLogin = await request.post("/api/v1/auth/login", { data: commercial });
  expect(commLogin.status()).toBe(200);

  // Commercial can read products
  const listRes = await request.get("/api/v1/products");
  expect(listRes.status()).toBe(200);
  const listJson = await listRes.json();
  expect(Array.isArray(listJson.data)).toBe(true);

  // Commercial cannot create a product (403)
  const createRes = await request.post("/api/v1/products", {
    data: { id: 999, name: "Unauthorized", price: "100.00" },
  });
  expect(createRes.status()).toBe(403);
});

test.describe("product update, hybrid delete, archive, and RBAC", () => {
  test.beforeAll(async () => {
    const hash = await hashPassword(admin.password);
    const adminRow = await db.orm.public.User.first({ username: admin.username });
    const commRow = await db.orm.public.User.first({ username: commercial.username });

    await db.orm.public.User.create({
      name: "Chef Produit",
      username: "pm.prod",
      passwordHash: hash,
      role: "PRODUCT_MANAGER",
      createdById: adminRow?.id,
    });
    await db.orm.public.User.create({
      name: "Gestionnaire Commandes",
      username: "om.prod",
      passwordHash: hash,
      role: "ORDER_MANAGER",
      createdById: adminRow?.id,
    });
    await db.orm.public.User.create({
      name: "Gestionnaire Stock",
      username: "sm.prod",
      passwordHash: hash,
      role: "STOCK_MANAGER",
      createdById: adminRow?.id,
    });

    await db.orm.public.Product.create({
      id: 701,
      reference: 701,
      name: "Produit Modifiable",
      price: "400.00",
      isAvailable: true,
      stockQuantity: 100,
      createdById: adminRow?.id,
    });
    await db.orm.public.Product.create({
      id: 702,
      reference: 702,
      name: "Produit Historique",
      price: "890.00",
      isAvailable: true,
      stockQuantity: 100,
      createdById: adminRow?.id,
    });

    if (commRow) {
      const order = await db.orm.public.Order.create({
        commercialId: commRow.id,
        customerName: "Client Snapshot",
        customerPhone: "0550778899",
        wilaya: "Blida",
        commune: "Blida",
        subtotalAmount: "890.00",
        reductionAmount: "0.00",
        totalAmount: "890.00",
      });
      await db.orm.public.OrderItem.create({
        orderId: order.id,
        productId: 702,
        productReference: 702,
        productName: "Produit Historique",
        quantity: 2,
        unitPrice: "890.00",
      });
    }
  });

  test("PRODUCT_MANAGER updates and hard-deletes an unordered product via confirmation modal", async ({
    page,
  }) => {
    await page.goto("/connexion");
    await page.getByLabel("Nom d'utilisateur").fill("pm.prod");
    await page.getByLabel("Mot de passe").fill(admin.password);
    await page.getByRole("button", { name: "Se connecter" }).click();
    await expect(page).toHaveURL(/\/admin\/produits$/);

    // Edit product 701
    const item701 = visibleProductItem(page, /#701/);
    await item701.getByRole("button", { name: "Modifier" }).click();
    await expect(page.getByRole("heading", { name: "Modifier le produit #701" })).toBeVisible();
    await page.getByLabel("Nom du produit").fill("Produit Mis à Jour");
    await page.getByLabel("Prix unitaire (DA)").fill("525.00");
    await page.getByRole("button", { name: "Mettre à jour" }).click();

    await expect(visibleProductItem(page, /#701/)).toContainText("Produit Mis à Jour");
    await expect(visibleProductItem(page, /#701/)).toContainText("525,00 DA");

    // Delete unordered product 701
    await visibleProductItem(page, /#701/).getByRole("button", { name: "Supprimer" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Confirmer la suppression" }).click();

    await expect(page.getByRole("status")).toContainText("Produit supprimé définitivement.");
    await expect(visibleProductItem(page, /#701/)).toHaveCount(0);
  });

  test("deleting an ordered product archives it from catalogs while preserving historical order snapshot", async ({
    page,
    browser,
  }) => {
    await page.goto("/connexion");
    await page.getByLabel("Nom d'utilisateur").fill("pm.prod");
    await page.getByLabel("Mot de passe").fill(admin.password);
    await page.getByRole("button", { name: "Se connecter" }).click();
    await expect(page).toHaveURL(/\/admin\/produits$/);

    await visibleProductItem(page, /#702/).getByRole("button", { name: "Supprimer" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Confirmer la suppression" }).click();

    await expect(page.getByRole("status")).toContainText(
      "Produit archivé (présent dans des commandes existantes)."
    );
    await expect(visibleProductItem(page, /#702/)).toHaveCount(0);

    // Commercial sees neither #702 in /commercial catalog, yet sees it inside historical order
    const commCtx = await browser.newContext();
    const commPage = await commCtx.newPage();
    await commPage.goto("/connexion");
    await commPage.getByLabel("Nom d'utilisateur").fill(commercial.username);
    await commPage.getByLabel("Mot de passe").fill(commercial.password);
    await commPage.getByRole("button", { name: "Se connecter" }).click();
    await expect(commPage).toHaveURL(/\/commercial$/);
    await expect(commPage.getByText("Produit Historique")).toHaveCount(0);

    await commPage.getByRole("link", { name: "Mes commandes" }).click();
    await expect(commPage).toHaveURL(/\/commercial\/commandes$/);
    const orderRow = visibleProductItem(commPage, /Client Snapshot/);
    await expect(orderRow).toBeVisible();
    await orderRow.getByRole("button", { name: "Détail" }).click();
    await expect(commPage.getByRole("dialog")).toContainText("Produit Historique");
    await commCtx.close();
  });

  test("REST RBAC checks on DELETE /api/v1/products/:id", async () => {
    for (const username of [commercial.username, "om.prod", "sm.prod"]) {
      const ctx = await playwrightRequest.newContext({ baseURL: "http://127.0.0.1:3000" });
      const login = await ctx.post("/api/v1/auth/login", {
        data: { username, password: admin.password },
      });
      expect(login.status()).toBe(200);

      const res = await ctx.delete("/api/v1/products/501");
      expect(res.status(), `DELETE product by ${username}`).toBe(403);
      await ctx.dispose();
    }
  });
});

