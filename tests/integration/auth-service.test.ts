import { beforeEach, describe, expect, it } from "vitest";
import {
  authenticate,
  createSession,
  createUser,
  deleteOrArchiveUser,
  deleteSession,
  getUserFromSessionToken,
  listOrderOwnerCandidates,
  listUsers,
  updateUser,
} from "@/lib/auth/service";
import { hashPassword } from "@/lib/auth/password";
import { clearFailedLogins, getLoginLock, recordFailedLogin } from "@/lib/auth/throttle";
import { createOrder, claimOrder, resolveOrderCommercialId, confirmOrder } from "@/lib/orders/service";
import { createProduct as createProductService } from "@/lib/products/service";
import { db } from "@/prisma/db";

const SOLID_PASSWORD = "un-mot-de-passe-solide";

type ProductFixtureInput = Omit<Parameters<typeof createProductService>[0], "stockQuantity"> & {
  stockQuantity?: number;
};

function createProduct(input: ProductFixtureInput, adminId: number) {
  return createProductService({ ...input, stockQuantity: input.stockQuantity ?? 100 }, adminId);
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

describe("authentication database services", () => {
  beforeEach(cleanDatabase);

  it("resolves and revokes a server-side session", async () => {
    const user = await db.orm.public.User.create({
      name: "Admin",
      username: "admin",
      passwordHash: await hashPassword(SOLID_PASSWORD),
      role: "SUPERADMIN",
    });
    const token = await createSession(user.id);
    await expect(getUserFromSessionToken(token)).resolves.toMatchObject({ id: user.id, role: "SUPERADMIN" });
    await deleteSession(token);
    await expect(getUserFromSessionToken(token)).resolves.toBeNull();
  });

  it("pages users and locks repeated failed login attempts", async () => {
    const hash = await hashPassword(SOLID_PASSWORD);
    await db.orm.public.User.create({ name: "Admin", username: "admin", passwordHash: hash, role: "SUPERADMIN" });
    await db.orm.public.User.create({ name: "Commercial", username: "commercial", passwordHash: hash, role: "COMMERCIAL" });
    const page = await listUsers(1);
    expect(page.data).toHaveLength(1);
    expect(page.nextCursor).not.toBeNull();
    for (let attempt = 0; attempt < 4; attempt += 1) await expect(recordFailedLogin("admin", "127.0.0.1")).resolves.toBeNull();
    await expect(recordFailedLogin("admin", "127.0.0.1")).resolves.toBeInstanceOf(Date);
    await expect(getLoginLock("admin", "127.0.0.1")).resolves.toBeInstanceOf(Date);
    await clearFailedLogins("admin", "127.0.0.1");
    await expect(getLoginLock("admin", "127.0.0.1")).resolves.toBeNull();
  });

  it("updates users across roles, checks username conflicts, and revokes sessions on role/password changes", async () => {
    const admin = await db.orm.public.User.create({
      name: "Superadmin",
      username: "admin",
      passwordHash: await hashPassword(SOLID_PASSWORD),
      role: "SUPERADMIN",
    });
    const target = await createUser(
      {
        name: "Sami Commercial",
        username: "sami.c",
        password: SOLID_PASSWORD,
        role: "COMMERCIAL",
      },
      admin.id
    );
    expect(target).not.toBeNull();

    const sessionToken = await createSession(target!.id);

    // Profile-only update keeps session valid
    const nameUpdate = await updateUser(
      target!.id,
      { name: "Sami Renommé", username: "sami.renomme" },
      admin.id
    );
    expect(nameUpdate).toMatchObject({
      ok: true,
      user: { name: "Sami Renommé", username: "sami.renomme", role: "COMMERCIAL" },
    });
    await expect(getUserFromSessionToken(sessionToken)).resolves.toMatchObject({
      id: target!.id,
      username: "sami.renomme",
    });

    // Duplicate username returns conflict
    const duplicateUpdate = await updateUser(target!.id, { username: "admin" }, admin.id);
    expect(duplicateUpdate).toEqual({ ok: false, reason: "conflict" });

    // Role change revokes active session
    const roleUpdate = await updateUser(target!.id, { role: "ORDER_MANAGER" }, admin.id);
    expect(roleUpdate).toMatchObject({
      ok: true,
      user: { role: "ORDER_MANAGER" },
    });
    await expect(getUserFromSessionToken(sessionToken)).resolves.toBeNull();

    // Password reset revokes active session and updates credentials
    const newSession = await createSession(target!.id);
    const pwUpdate = await updateUser(
      target!.id,
      { password: "nouveau-mot-de-passe-solide" },
      admin.id
    );
    expect(pwUpdate.ok).toBe(true);
    await expect(getUserFromSessionToken(newSession)).resolves.toBeNull();
    await expect(authenticate("sami.renomme", SOLID_PASSWORD)).resolves.toBeNull();
    await expect(authenticate("sami.renomme", "nouveau-mot-de-passe-solide")).resolves.toMatchObject({
      id: target!.id,
      role: "ORDER_MANAGER",
    });
  });

  it("blocks self-demotion, self-deletion, and demoting/deleting the last active SUPERADMIN", async () => {
    const admin1 = await db.orm.public.User.create({
      name: "Admin Un",
      username: "admin1",
      passwordHash: await hashPassword(SOLID_PASSWORD),
      role: "SUPERADMIN",
    });

    await expect(updateUser(admin1.id, { role: "COMMERCIAL" }, admin1.id)).resolves.toEqual({
      ok: false,
      reason: "self_action",
    });
    await expect(deleteOrArchiveUser(admin1.id, admin1.id)).resolves.toEqual({
      ok: false,
      reason: "self_action",
    });

    // Updating own name without changing role succeeds
    const selfRename = await updateUser(admin1.id, { name: "Admin Principal" }, admin1.id);
    expect(selfRename).toMatchObject({ ok: true, user: { name: "Admin Principal", role: "SUPERADMIN" } });

    // If an external actor attempts to demote/delete the only active SUPERADMIN
    await expect(updateUser(admin1.id, { role: "ORDER_MANAGER" }, 999999)).resolves.toEqual({
      ok: false,
      reason: "last_superadmin",
    });
    await expect(deleteOrArchiveUser(admin1.id, 999999)).resolves.toEqual({
      ok: false,
      reason: "last_superadmin",
    });

    // Adding a second SUPERADMIN lifts the last-superadmin block on the first
    const admin2 = await createUser(
      {
        name: "Admin Deux",
        username: "admin2",
        password: SOLID_PASSWORD,
        role: "SUPERADMIN",
      },
      admin1.id
    );
    expect(admin2).not.toBeNull();

    const demoteOne = await updateUser(admin2!.id, { role: "PRODUCT_MANAGER" }, admin1.id);
    expect(demoteOne).toMatchObject({ ok: true, user: { role: "PRODUCT_MANAGER" } });

    await expect(deleteOrArchiveUser(admin2!.id, admin1.id)).resolves.toEqual({
      ok: true,
      mode: "deleted",
      id: admin2!.id,
    });
  });

  it("hard-deletes unused users and clears nullable creator FKs", async () => {
    const admin = await db.orm.public.User.create({
      name: "Admin",
      username: "admin",
      passwordHash: await hashPassword(SOLID_PASSWORD),
      role: "SUPERADMIN",
    });
    const pm = await createUser(
      {
        name: "Produit Manager",
        username: "pm.unused",
        password: SOLID_PASSWORD,
        role: "PRODUCT_MANAGER",
      },
      admin.id
    );
    expect(pm).not.toBeNull();

    const createdChild = await createUser(
      {
        name: "Enfant",
        username: "child.user",
        password: SOLID_PASSWORD,
        role: "COMMERCIAL",
      },
      pm!.id
    );
    const createdProduct = await createProduct(
      { reference: 301, name: "Café", price: "450.00", isAvailable: true },
      pm!.id
    );
    expect(createdChild).not.toBeNull();
    expect(createdProduct).not.toBeNull();

    const deleted = await deleteOrArchiveUser(pm!.id, admin.id);
    expect(deleted).toEqual({ ok: true, mode: "deleted", id: pm!.id });

    // Record is gone and username is reusable
    expect(await db.orm.public.User.first({ id: pm!.id })).toBeNull();
    const productAfter = await db.orm.public.Product.first({ id: createdProduct!.id });
    expect(productAfter?.createdById).toBeNull();
    const childAfter = await db.orm.public.User.first({ id: createdChild!.id });
    expect(childAfter?.createdById).toBeNull();

    const reused = await createUser(
      {
        name: "Nouveau PM",
        username: "pm.unused",
        password: SOLID_PASSWORD,
        role: "PRODUCT_MANAGER",
      },
      admin.id
    );
    expect(reused).not.toBeNull();
  });

  it("soft-archives users referenced in orders or status history, blocks login/sessions, and preserves history", async () => {
    const admin = await db.orm.public.User.create({
      name: "Admin",
      username: "admin",
      passwordHash: await hashPassword(SOLID_PASSWORD),
      role: "SUPERADMIN",
    });
    const commercial = await createUser(
      {
        name: "Commercial Actif",
        username: "comm.hist",
        password: SOLID_PASSWORD,
        role: "COMMERCIAL",
      },
      admin.id
    );
    const stockManager = await createUser(
      {
        name: "Stock Actif",
        username: "stock.hist",
        password: SOLID_PASSWORD,
        role: "STOCK_MANAGER",
      },
      admin.id
    );
    const archiveProduct = await createProduct({ reference: 401, name: "Thé Vert", price: "300.00", isAvailable: true }, admin.id);

    const orderResult = await createOrder(
      {
        customerName: "Client Test",
        customerPhone: "0550123456",
        wilaya: "Alger",
        commune: "Hydra",
        items: [{ productId: archiveProduct!.id, quantity: 2 }],
      },
      commercial!.id
    );
    expect(orderResult.ok).toBe(true);
    if (!orderResult.ok) return;

    await confirmOrder(orderResult.order.id, { id: admin.id, role: "SUPERADMIN" }, "BON-ARCHIVE");
    await claimOrder(orderResult.order.id, stockManager!.id);

    const commSession = await createSession(commercial!.id);
    const stockSession = await createSession(stockManager!.id);

    // Archive commercial (referenced via Order.commercialId)
    const commDelete = await deleteOrArchiveUser(commercial!.id, admin.id);
    expect(commDelete).toEqual({ ok: true, mode: "archived", id: commercial!.id });

    // Archive stock manager (referenced via Order.preparedById + OrderStatusHistory.actorId)
    const stockDelete = await deleteOrArchiveUser(stockManager!.id, admin.id);
    expect(stockDelete).toEqual({ ok: true, mode: "archived", id: stockManager!.id });

    // Auth & sessions revoked immediately
    await expect(authenticate("comm.hist", SOLID_PASSWORD)).resolves.toBeNull();
    await expect(authenticate("stock.hist", SOLID_PASSWORD)).resolves.toBeNull();
    await expect(getUserFromSessionToken(commSession)).resolves.toBeNull();
    await expect(getUserFromSessionToken(stockSession)).resolves.toBeNull();

    // Hidden from default listUsers, shown with includeArchived: true
    const defaultList = await listUsers(25);
    expect(defaultList.data.map((u) => u.id)).toEqual([admin.id]);

    const fullList = await listUsers(25, undefined, { includeArchived: true });
    expect(fullList.data.map((u) => u.id)).toEqual([admin.id, commercial!.id, stockManager!.id]);
    expect(fullList.data.find((u) => u.id === commercial!.id)).toMatchObject({
      isActive: false,
    });

    // Username stays reserved
    await expect(
      createUser(
        {
          name: "Clone",
          username: "comm.hist",
          password: SOLID_PASSWORD,
          role: "COMMERCIAL",
        },
        admin.id
      )
    ).resolves.toBeNull();

    // Excluded from commercial lookup & order owner assignment
    const candidates = await listOrderOwnerCandidates();
    expect(candidates.map((u) => u.id)).toEqual([admin.id]);
    await expect(
      resolveOrderCommercialId({ id: admin.id, role: "SUPERADMIN" }, commercial!.id)
    ).resolves.toMatchObject({ ok: false });

    // Historical order preserves references cleanly
    const persistedOrder = await db.orm.public.Order.first({ id: orderResult.order.id });
    expect(persistedOrder?.commercialId).toBe(commercial!.id);
    expect(persistedOrder?.preparedById).toBe(stockManager!.id);
  });
});
