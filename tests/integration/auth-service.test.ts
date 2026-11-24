import { beforeEach, describe, expect, it } from "vitest";
import { createSession, deleteSession, getUserFromSessionToken, listUsers } from "@/lib/auth/service";
import { hashPassword } from "@/lib/auth/password";
import { clearFailedLogins, getLoginLock, recordFailedLogin } from "@/lib/auth/throttle";
import { db } from "@/prisma/db";

async function cleanDatabase() {
  await db.orm.public.Session.where((session) => session.id.gt(0)).deleteAll();
  await db.orm.public.AuthThrottle.where((throttle) => throttle.key.gt("")).deleteAll();
  await db.orm.public.OrderItem.where((item) => item.id.gt(0)).deleteAll();
  await db.orm.public.Order.where((order) => order.id.gt(0)).deleteAll();
  await db.orm.public.Product.where((product) => product.id.gt(0)).deleteAll();
  await db.orm.public.User.where((user) => user.id.gt(0)).deleteAll();
}

describe("authentication database services", () => {
  beforeEach(cleanDatabase);

  it("resolves and revokes a server-side session", async () => {
    const user = await db.orm.public.User.create({ name: "Admin", username: "admin", passwordHash: await hashPassword("un-mot-de-passe-solide"), role: "SUPERADMIN" });
    const token = await createSession(user.id);
    await expect(getUserFromSessionToken(token)).resolves.toMatchObject({ id: user.id, role: "SUPERADMIN" });
    await deleteSession(token);
    await expect(getUserFromSessionToken(token)).resolves.toBeNull();
  });

  it("pages users and locks repeated failed login attempts", async () => {
    const hash = await hashPassword("un-mot-de-passe-solide");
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
});
