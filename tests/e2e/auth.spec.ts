import { expect, test } from "@playwright/test";
import { db } from "@/prisma/db";
import { hashPassword } from "@/lib/auth/password";

const admin = { username: "admin", password: "un-mot-de-passe-solide" };

test.beforeAll(async () => {
  await db.orm.public.Session.where((session) => session.id.gt(0)).deleteAll();
  await db.orm.public.AuthThrottle.where((throttle) => throttle.key.gt("")).deleteAll();
  await db.orm.public.OrderItem.where((item) => item.id.gt(0)).deleteAll();
  await db.orm.public.Order.where((order) => order.id.gt(0)).deleteAll();
  await db.orm.public.Product.where((product) => product.id.gt(0)).deleteAll();
  await db.orm.public.User.where((user) => user.id.gt(0)).deleteAll();
  await db.orm.public.User.create({ name: "Administrateur", username: admin.username, passwordHash: await hashPassword(admin.password), role: "SUPERADMIN" });
});

test.afterAll(async () => {
  await db.orm.public.Session.where((session) => session.id.gt(0)).deleteAll();
  await db.orm.public.AuthThrottle.where((throttle) => throttle.key.gt("")).deleteAll();
  await db.orm.public.OrderItem.where((item) => item.id.gt(0)).deleteAll();
  await db.orm.public.Order.where((order) => order.id.gt(0)).deleteAll();
  await db.orm.public.Product.where((product) => product.id.gt(0)).deleteAll();
  await db.orm.public.User.where((user) => user.id.gt(0)).deleteAll();
});

test("admin login, commercial creation, and logout", async ({ page }) => {
  await page.goto("/connexion");
  await page.getByLabel("Nom d'utilisateur").fill(admin.username);
  await page.getByLabel("Mot de passe").fill(admin.password);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/admin\/utilisateurs$/);
  await page.getByLabel("Nom complet").fill("Sami Ventes");
  await page.getByLabel("Nom d'utilisateur").fill("sami.ventes");
  await page.getByLabel("Mot de passe").fill("un-autre-mot-de-passe");
  await page.getByRole("button", { name: "Créer le compte" }).click();
  await expect(page.getByRole("cell", { name: "sami.ventes" })).toBeVisible();
  await page.getByRole("button", { name: "Se déconnecter" }).click();
  await expect(page).toHaveURL(/\/connexion$/);
});

test("commercial reaches the pending dashboard and cannot access administration", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/connexion");
  await page.getByLabel("Nom d'utilisateur").fill("sami.ventes");
  await page.getByLabel("Mot de passe").fill("un-autre-mot-de-passe");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/commercial$/);
  await expect(page.getByText("Gestion des commandes")).toBeVisible();
  await page.goto("/admin/utilisateurs");
  await expect(page).toHaveURL(/\/commercial$/);
  await context.close();
});

test("REST authentication exposes the current safe user", async ({ request }) => {
  const login = await request.post("/api/v1/auth/login", { data: admin });
  expect(login.status()).toBe(200);
  expect((await login.json()).data).toMatchObject({ username: admin.username, role: "SUPERADMIN" });
  const me = await request.get("/api/v1/auth/me");
  expect(me.status()).toBe(200);
  expect((await me.json()).data).not.toHaveProperty("passwordHash");
});

