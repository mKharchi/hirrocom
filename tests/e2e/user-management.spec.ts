import { expect, request as playwrightRequest, test, type Page } from "@playwright/test";
import { hashPassword } from "@/lib/auth/password";
import { db } from "@/prisma/db";

const PASSWORD = "un-mot-de-passe-solide";

function visibleItem(page: Page, pattern: string | RegExp) {
  return page
    .locator(".table-desktop-view tbody tr:visible, .table-cards-view .table-card:visible")
    .filter({ hasText: pattern });
}

async function cleanDatabase() {
  await db.orm.public.Session.where((session) => session.id.gt(0)).deleteAll();
  await db.orm.public.AuthThrottle.where((throttle) => throttle.key.gt("")).deleteAll();
  await db.orm.public.OrderStatusHistory.where((history) => history.id.gt(0)).deleteAll();
  await db.orm.public.OrderItem.where((item) => item.id.gt(0)).deleteAll();
  await db.orm.public.Order.where((order) => order.id.gt(0)).deleteAll();
  await db.orm.public.Product.where((product) => product.id.gt(0)).deleteAll();
  await db.orm.public.User.where((user) => user.id.gt(0)).deleteAll();
}

async function makeAuthContext(username: string, password = PASSWORD) {
  const context = await playwrightRequest.newContext({ baseURL: "http://127.0.0.1:3000" });
  const response = await context.post("/api/v1/auth/login", {
    data: { username, password },
  });
  expect(response.status(), `login for ${username}`).toBe(200);
  return context;
}

test.describe("superadmin user management CRUD and hybrid archiving", () => {
  let superadminId = 0;
  let unusedUserId = 0;
  let commercialWithOrderId = 0;

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    await cleanDatabase();
    const passwordHash = await hashPassword(PASSWORD);

    const admin = await db.orm.public.User.create({
      name: "Superadmin",
      username: "admin",
      passwordHash,
      role: "SUPERADMIN",
    });
    superadminId = admin.id;

    const pm = await db.orm.public.User.create({
      name: "Gestionnaire Produits",
      username: "pm.user",
      passwordHash,
      role: "PRODUCT_MANAGER",
      createdById: admin.id,
    });

    await db.orm.public.User.create({
      name: "Commercial RBAC",
      username: "comm.rbac",
      passwordHash,
      role: "COMMERCIAL",
      createdById: pm.id,
    });

    await db.orm.public.User.create({
      name: "Gestionnaire Commandes",
      username: "om.user",
      passwordHash,
      role: "ORDER_MANAGER",
      createdById: admin.id,
    });

    await db.orm.public.User.create({
      name: "Gestionnaire Stock",
      username: "sm.user",
      passwordHash,
      role: "STOCK_MANAGER",
      createdById: admin.id,
    });

    const unused = await db.orm.public.User.create({
      name: "Compte Inutilisé",
      username: "unused.user",
      passwordHash,
      role: "COMMERCIAL",
      createdById: admin.id,
    });
    unusedUserId = unused.id;

    const commercialWithOrder = await db.orm.public.User.create({
      name: "Vendeur Historique",
      username: "vendeur.hist",
      passwordHash,
      role: "COMMERCIAL",
      createdById: admin.id,
    });
    commercialWithOrderId = commercialWithOrder.id;

    const product = await db.orm.public.Product.create({
      id: 601,
      reference: 601,
      name: "Huile Olive 1L",
      price: "950.00",
      isAvailable: true,
      stockQuantity: 100,
      createdById: admin.id,
    });

    const order = await db.orm.public.Order.create({
      commercialId: commercialWithOrder.id,
      customerName: "Client Historique",
      customerPhone: "0550445566",
      wilaya: "Alger",
      commune: "Bab Ezzouar",
      subtotalAmount: "950.00",
      reductionAmount: "0.00",
      totalAmount: "950.00",
    });

    await db.orm.public.OrderItem.create({
      orderId: order.id,
      productId: product.id,
      productReference: product.reference,
      productName: product.name,
      quantity: 1,
      unitPrice: product.price,
    });
  });

  test.afterAll(cleanDatabase);

  test("SUPERADMIN creates across roles, updates name/role/password, and updated user logs in to new route", async ({
    page,
    browser,
  }) => {
    await page.goto("/connexion");
    await page.getByLabel("Nom d'utilisateur").fill("admin");
    await page.getByLabel("Mot de passe").fill(PASSWORD);
    await page.getByRole("button", { name: "Se connecter" }).click();
    await expect(page).toHaveURL(/\/admin\/utilisateurs$/);

    // Create ORDER_MANAGER
    await page.getByLabel("Nom complet").fill("Nadia Commandes");
    await page.getByLabel("Nom d'utilisateur").fill("nadia.cmd");
    await page.getByLabel("Mot de passe").fill(PASSWORD);
    await page.getByLabel("Rôle").selectOption("ORDER_MANAGER");
    await page.getByRole("button", { name: "Créer le compte" }).click();
    await expect(visibleItem(page, /nadia\.cmd/)).toBeVisible();
    await expect(visibleItem(page, /nadia\.cmd/)).toContainText("Gestionnaire commandes");

    // Create COMMERCIAL
    await page.getByLabel("Nom complet").fill("Karim Ventes");
    await page.getByLabel("Nom d'utilisateur").fill("karim.ventes");
    await page.getByLabel("Mot de passe").fill(PASSWORD);
    await page.getByLabel("Rôle").selectOption("COMMERCIAL");
    await page.getByRole("button", { name: "Créer le compte" }).click();
    await expect(visibleItem(page, /karim\.ventes/)).toBeVisible();

    // Edit Karim -> STOCK_MANAGER with new password
    await visibleItem(page, /karim\.ventes/).getByRole("button", { name: "Modifier" }).click();
    await expect(page.getByRole("heading", { name: "Modifier le compte" })).toBeVisible();
    await page.getByLabel("Nom complet").fill("Karim Stock");
    await page.getByLabel("Rôle").selectOption("STOCK_MANAGER");
    await page
      .getByLabel("Nouveau mot de passe (laisser vide pour conserver)")
      .fill("nouveau-mot-de-passe-456");
    await page.getByRole("button", { name: "Enregistrer" }).click();

    await expect(page.getByRole("status")).toContainText("Compte mis à jour.");
    await expect(visibleItem(page, /karim\.ventes/)).toContainText("Karim Stock");
    await expect(visibleItem(page, /karim\.ventes/)).toContainText("Gestionnaire stock");

    // Verify Karim logs in with new password and lands on /admin/commandes
    const ctx = await browser.newContext();
    const karimPage = await ctx.newPage();
    await karimPage.goto("/connexion");
    await karimPage.getByLabel("Nom d'utilisateur").fill("karim.ventes");
    await karimPage.getByLabel("Mot de passe").fill("nouveau-mot-de-passe-456");
    await karimPage.getByRole("button", { name: "Se connecter" }).click();
    await expect(karimPage).toHaveURL(/\/admin\/commandes$/);
    await ctx.close();
  });

  test("SUPERADMIN hard-deletes unused users and soft-archives users with orders while preserving history", async ({
    page,
    request,
  }) => {
    await page.goto("/connexion");
    await page.getByLabel("Nom d'utilisateur").fill("admin");
    await page.getByLabel("Mot de passe").fill(PASSWORD);
    await page.getByRole("button", { name: "Se connecter" }).click();
    await expect(page).toHaveURL(/\/admin\/utilisateurs$/);

    // Hard-delete unused.user
    await visibleItem(page, /unused\.user/).getByRole("button", { name: "Supprimer" }).click();
    const unusedDialog = page.getByRole("dialog");
    await expect(unusedDialog).toBeVisible();
    await unusedDialog.getByRole("button", { name: "Confirmer la suppression" }).click();
    await expect(page.getByRole("status")).toContainText("Compte supprimé définitivement.");
    await expect(visibleItem(page, /unused\.user/)).toHaveCount(0);

    // Soft-archive vendeur.hist (linked to order)
    await visibleItem(page, /vendeur\.hist/).getByRole("button", { name: "Supprimer" }).click();
    const histDialog = page.getByRole("dialog");
    await expect(histDialog).toBeVisible();
    await histDialog.getByRole("button", { name: "Confirmer la suppression" }).click();
    await expect(page.getByRole("status")).toContainText(
      "Compte archivé (lié à des commandes existantes)."
    );
    await expect(visibleItem(page, /vendeur\.hist/)).toHaveCount(0);

    // Toggle "Afficher les comptes archivés"
    await page.getByLabel("Afficher les comptes archivés").check();
    const archivedItem = visibleItem(page, /vendeur\.hist/);
    await expect(archivedItem).toBeVisible();
    await expect(archivedItem).toContainText("Archivé");
    await expect(archivedItem.getByRole("button", { name: "Modifier" })).toHaveCount(0);
    await expect(archivedItem.getByRole("button", { name: "Supprimer" })).toHaveCount(0);

    // Archived user login fails with 401
    const loginRes = await request.post("/api/v1/auth/login", {
      data: { username: "vendeur.hist", password: PASSWORD },
    });
    expect(loginRes.status()).toBe(401);

    // Historical order remains visible in /admin/commandes
    await page.getByRole("link", { name: "Commandes" }).click();
    await expect(page).toHaveURL(/\/admin\/commandes$/);
    const histOrderRow = visibleItem(page, /Client Historique/);
    await expect(histOrderRow).toBeVisible();
    await expect(histOrderRow).toContainText("Vendeur Historique");
  });

  test("REST RBAC and guardrail enforcement on /api/v1/users/:id", async () => {
    for (const nonAdmin of ["pm.user", "om.user", "sm.user", "comm.rbac"]) {
      const ctx = await makeAuthContext(nonAdmin);
      const patchRes = await ctx.patch(`/api/v1/users/${commercialWithOrderId}`, {
        data: { name: "Interdit" },
      });
      expect(patchRes.status(), `PATCH by ${nonAdmin}`).toBe(403);

      const deleteRes = await ctx.delete(`/api/v1/users/${commercialWithOrderId}`);
      expect(deleteRes.status(), `DELETE by ${nonAdmin}`).toBe(403);
      await ctx.dispose();
    }

    const adminCtx = await makeAuthContext("admin");
    const selfDelete = await adminCtx.delete(`/api/v1/users/${superadminId}`);
    expect(selfDelete.status()).toBe(409);

    const selfDemote = await adminCtx.patch(`/api/v1/users/${superadminId}`, {
      data: { role: "COMMERCIAL" },
    });
    expect(selfDemote.status()).toBe(409);

    const unusedLookup = await db.orm.public.User.first({ id: unusedUserId });
    if (!unusedLookup) {
      const notFoundDelete = await adminCtx.delete(`/api/v1/users/${unusedUserId}`);
      expect(notFoundDelete.status()).toBe(404);
    }
    await adminCtx.dispose();
  });
});
