import { beforeEach, describe, expect, it } from "vitest";
import {
  createProduct,
  getProductById,
  listProducts,
  toggleProductAvailability,
  updateProduct,
} from "@/lib/products/service";
import { hashPassword } from "@/lib/auth/password";
import { db } from "@/prisma/db";

async function cleanDatabase() {
  await db.orm.public.Session.where((session) => session.id.gt(0)).deleteAll();
  await db.orm.public.AuthThrottle.where((throttle) => throttle.key.gt("")).deleteAll();
  await db.orm.public.OrderItem.where((item) => item.id.gt(0)).deleteAll();
  await db.orm.public.Order.where((order) => order.id.gt(0)).deleteAll();
  await db.orm.public.Product.where((product) => product.id.gt(0)).deleteAll();
  await db.orm.public.User.where((user) => user.id.gt(0)).deleteAll();
}

describe("product service database operations", () => {
  beforeEach(cleanDatabase);

  it("creates a product and prevents duplicate IDs", async () => {
    const admin = await db.orm.public.User.create({
      name: "Admin",
      username: "admin",
      passwordHash: await hashPassword("un-mot-de-passe-solide"),
      role: "SUPERADMIN",
    });

    const created = await createProduct(
      {
        id: 101,
        name: "Café Arabica",
        price: "600.00",
        isAvailable: true,
        pictureUrl: "/uploads/products/cafe.jpg",
      },
      admin.id
    );

    expect(created).toMatchObject({
      id: 101,
      name: "Café Arabica",
      price: "600.00",
      isAvailable: true,
      createdById: admin.id,
    });

    // Attempt duplicate
    const duplicate = await createProduct(
      {
        id: 101,
        name: "Autre Café",
        price: "800.00",
      },
      admin.id
    );
    expect(duplicate).toBeNull();
  });

  it("updates and toggles product availability", async () => {
    const admin = await db.orm.public.User.create({
      name: "Admin",
      username: "admin",
      passwordHash: await hashPassword("un-mot-de-passe-solide"),
      role: "SUPERADMIN",
    });

    await createProduct(
      {
        id: 202,
        name: "Thé Noir",
        price: "350.00",
        isAvailable: true,
      },
      admin.id
    );

    const updated = await updateProduct(202, {
      name: "Thé Noir Supérieur",
      price: "400.00",
    });
    expect(updated?.name).toBe("Thé Noir Supérieur");
    expect(updated?.price).toBe("400.00");

    const toggled = await toggleProductAvailability(202);
    expect(toggled?.isAvailable).toBe(false);

    const fetched = await getProductById(202);
    expect(fetched?.isAvailable).toBe(false);
  });

  it("filters and searches products by name, ID and availability", async () => {
    const admin = await db.orm.public.User.create({
      name: "Admin",
      username: "admin",
      passwordHash: await hashPassword("un-mot-de-passe-solide"),
      role: "SUPERADMIN",
    });

    await createProduct({ id: 1, name: "Chocolat Noir", price: "250.00", isAvailable: true }, admin.id);
    await createProduct({ id: 2, name: "Chocolat Lait", price: "230.00", isAvailable: false }, admin.id);
    await createProduct({ id: 3, name: "Biscuits Vanille", price: "150.00", isAvailable: true }, admin.id);

    // Filter available only
    const availableOnly = await listProducts({ availableOnly: true });
    expect(availableOnly.data).toHaveLength(2);
    expect(availableOnly.data.map((p) => p.name)).toEqual(["Chocolat Noir", "Biscuits Vanille"]);

    // Search by name
    const searchByName = await listProducts({ search: "chocolat" });
    expect(searchByName.data).toHaveLength(2);

    // Search by exact ID
    const searchById = await listProducts({ search: "3" });
    expect(searchById.data).toHaveLength(1);
    expect(searchById.data[0].name).toBe("Biscuits Vanille");
  });
});
