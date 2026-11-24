import { expect, test } from "@playwright/test";
import { db } from "@/prisma/db";
import { hashPassword } from "@/lib/auth/password";

const admin = { username: "admin", password: "un-mot-de-passe-solide" };
const commercial = { username: "commercial", password: "un-mot-de-passe-solide" };

test.beforeAll(async () => {
  await db.orm.public.Session.where((session) => session.id.gt(0)).deleteAll();
  await db.orm.public.AuthThrottle.where((throttle) => throttle.key.gt("")).deleteAll();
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

  // Fill product form
  await page.getByLabel("Identifiant du produit (ID)").fill("501");
  await page.getByLabel("Nom du produit").fill("Café Moka 500g");
  await page.getByLabel("Prix unitaire (DA)").fill("750.00");
  await page.getByLabel("Ou lien direct de l'image (URL)").fill("https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd");
  await page.getByRole("button", { name: "Créer le produit" }).click();

  // Verify product appears in table
  await expect(page.getByRole("cell", { name: "#501" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Café Moka 500g", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "750,00 DA" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Disponible" })).toBeVisible();

  // Toggle availability
  await page.getByRole("button", { name: "Désactiver" }).click();
  await expect(page.getByRole("cell", { name: "Indisponible" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Activer" })).toBeVisible();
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

