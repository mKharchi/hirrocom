import { beforeEach, describe, expect, it } from "vitest";
import {
  createProduct as createProductService,
  deleteOrArchiveProduct,
  getProductById,
  listProducts,
  toggleProductAvailability,
  updateProduct,
} from "@/lib/products/service";
import { createOrder, getOrderById } from "@/lib/orders/service";
import { hashPassword } from "@/lib/auth/password";
import { db } from "@/prisma/db";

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

describe("product service database operations", () => {
  beforeEach(cleanDatabase);

  it("creates a product and prevents duplicate references", async () => {
    const admin = await db.orm.public.User.create({
      name: "Admin",
      username: "admin",
      passwordHash: await hashPassword("un-mot-de-passe-solide"),
      role: "SUPERADMIN",
    });

    const created = await createProduct(
      {
        reference: 101,
        name: "Café Arabica",
        price: "600.00",
        isAvailable: true,
        pictureUrl: "/uploads/products/cafe.jpg",
      },
      admin.id
    );

    expect(created).toMatchObject({
      reference: 101,
      name: "Café Arabica",
      price: "600.00",
      isAvailable: true,
      createdById: admin.id,
    });

    // Attempt duplicate
    const duplicate = await createProduct(
      {
        reference: 101,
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

    const created = await createProduct(
      {
        reference: 202,
        name: "Thé Noir",
        price: "350.00",
        isAvailable: true,
      },
      admin.id
    );

    expect(created).not.toBeNull();
    if (!created) throw new Error("Expected product creation to succeed");

    const updated = await updateProduct(created.id, {
      name: "Thé Noir Supérieur",
      price: "400.00",
    });
    expect(updated?.name).toBe("Thé Noir Supérieur");
    expect(updated?.price).toBe("400.00");

    const toggled = await toggleProductAvailability(created.id);
    expect(toggled?.isAvailable).toBe(false);

    const fetched = await getProductById(created.id);
    expect(fetched?.isAvailable).toBe(false);
  });

  it("filters and searches products by name, ID and availability", async () => {
    const admin = await db.orm.public.User.create({
      name: "Admin",
      username: "admin",
      passwordHash: await hashPassword("un-mot-de-passe-solide"),
      role: "SUPERADMIN",
    });

    await createProduct({ reference: 1, name: "Chocolat Noir", price: "250.00", isAvailable: true }, admin.id);
    await createProduct({ reference: 2, name: "Chocolat Lait", price: "230.00", isAvailable: false }, admin.id);
    await createProduct({ reference: 3, name: "Biscuits Vanille", price: "150.00", isAvailable: true }, admin.id);

    // Filter available only
    const availableOnly = await listProducts({ availableOnly: true });
    expect(availableOnly.data).toHaveLength(2);
    expect(availableOnly.data.map((p) => p.name)).toEqual(["Chocolat Noir", "Biscuits Vanille"]);

    // Search by name
    const searchByName = await listProducts({ search: "chocolat" });
    expect(searchByName.data).toHaveLength(2);

    // Search by exact reference
    const searchByReference = await listProducts({ search: "3" });
    expect(searchByReference.data).toHaveLength(1);
    expect(searchByReference.data[0].name).toBe("Biscuits Vanille");
    expect(searchByReference.data[0].reference).toBe(3);
  });

  it("hard-deletes unordered products and soft-archives products used in orders", async () => {
    const hash = await hashPassword("un-mot-de-passe-solide");
    const admin = await db.orm.public.User.create({
      name: "Admin",
      username: "admin",
      passwordHash: hash,
      role: "SUPERADMIN",
    });
    const commercial = await db.orm.public.User.create({
      name: "Commercial",
      username: "commercial",
      passwordHash: hash,
      role: "COMMERCIAL",
    });

    const freeProduct = await createProduct(
      { reference: 501, name: "Produit Libre", price: "100.00", isAvailable: true },
      admin.id
    );
    const orderedProduct = await createProduct(
      { reference: 502, name: "Produit Commandé", price: "250.00", isAvailable: true },
      admin.id
    );
    if (!freeProduct || !orderedProduct) throw new Error("Expected product creation to succeed");

    // Unordered product is hard-deleted and ID can be reused
    const deletedRes = await deleteOrArchiveProduct(freeProduct.id);
    expect(deletedRes).toEqual({ ok: true, mode: "deleted", id: freeProduct.id });
    await expect(getProductById(freeProduct.id)).resolves.toBeNull();
    const recreated = await createProduct({ reference: 501, name: "Nouveau 501", price: "120.00" }, admin.id);
    expect(recreated?.name).toBe("Nouveau 501");

    // Place an order containing product 502
    const orderRes = await createOrder(
      {
        customerName: "Client Historique",
        customerPhone: "0550998877",
        wilaya: "Oran",
        commune: "Oran",
        items: [{ productId: orderedProduct.id, quantity: 3 }],
      },
      commercial.id
    );
    expect(orderRes.ok).toBe(true);
    if (!orderRes.ok) return;

    // Deleting 502 soft-archives it
    const archivedRes = await deleteOrArchiveProduct(orderedProduct.id);
    expect(archivedRes).toEqual({ ok: true, mode: "archived", id: orderedProduct.id });

    // Subsequent delete returns not_found
    await expect(deleteOrArchiveProduct(orderedProduct.id)).resolves.toEqual({ ok: false, reason: "not_found" });

    // Excluded from getters, lists, numeric search, updates, toggles, and new orders
    await expect(getProductById(orderedProduct.id)).resolves.toBeNull();
    const activeList = await listProducts();
    expect(activeList.data.map((p) => p.reference)).toEqual([501]);
    const numericSearch = await listProducts({ search: "502" });
    expect(numericSearch.data).toHaveLength(0);

    await expect(updateProduct(orderedProduct.id, { name: "Modifié" })).resolves.toBeNull();
    await expect(toggleProductAvailability(orderedProduct.id)).resolves.toBeNull();

    const blockedOrder = await createOrder(
      {
        customerName: "Client 2",
        customerPhone: "0550112233",
        wilaya: "Alger",
        commune: "Alger",
        items: [{ productId: orderedProduct.id, quantity: 1 }],
      },
      commercial.id
    );
    expect(blockedOrder).toEqual({
      ok: false,
      reason: "unavailable_products",
      productIds: [orderedProduct.id],
    });

    // The archived reference is reusable by a new product with a different internal ID.
    const replacement = await createProduct(
      { reference: 502, name: "Réutilisé", price: "10.00" },
      admin.id
    );
    expect(replacement?.reference).toBe(502);
    expect(replacement?.id).not.toBe(orderedProduct.id);

    // Historical order snapshot remains intact
    const savedOrder = await getOrderById(orderRes.order.id);
    expect(savedOrder?.items[0]).toMatchObject({
      productId: orderedProduct.id,
      productReference: 502,
      productName: "Produit Commandé",
      quantity: 3,
      unitPrice: "250.00",
    });
  });
});
