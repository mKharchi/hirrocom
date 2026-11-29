import { db } from "@/prisma/db";
import type { DeleteProductResult, SafeProduct } from "./types";
import {
  createProductSchema,
  updateProductSchema,
  type CreateProductInput,
  type UpdateProductInput,
} from "./validation";

function toSafeProduct(product: {
  id: number;
  reference: number;
  name: string;
  price: string;
  isAvailable: boolean;
  stockQuantity: number;
  pictureUrl: string | null;
  archivedAt: Date | null;
  createdById: number | null;
  createdAt: Date;
  updatedAt: Date;
}): SafeProduct {
  return {
    id: product.id,
    reference: product.reference,
    name: product.name,
    price: product.price,
    isAvailable: product.isAvailable,
    stockQuantity: product.stockQuantity,
    pictureUrl: product.pictureUrl,
    archivedAt: product.archivedAt,
    createdById: product.createdById,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}

export async function createProduct(
  input: CreateProductInput,
  adminId: number
): Promise<SafeProduct | null> {
  const parsed = createProductSchema.parse(input);
  const existing = await db.orm.public.Product
    .where((product) => product.reference.eq(parsed.reference))
    .where((product) => product.archivedAt.isNull())
    .first();
  if (existing) return null;

  const product = await db.orm.public.Product.create({
    reference: parsed.reference,
    name: parsed.name,
    price: parsed.price,
    isAvailable: parsed.stockQuantity > 0 ? parsed.isAvailable : false,
    stockQuantity: parsed.stockQuantity,
    pictureUrl: parsed.pictureUrl ?? null,
    createdById: adminId,
  });

  return toSafeProduct(product);
}

export async function updateProduct(
  id: number,
  input: UpdateProductInput
): Promise<SafeProduct | null> {
  const parsed = updateProductSchema.parse(input);
  const existing = await db.orm.public.Product.first({ id });
  if (!existing || existing.archivedAt !== null) return null;

  const updates: Partial<{
    name: string;
    price: string;
    isAvailable: boolean;
    stockQuantity: number;
    pictureUrl: string | null;
  }> = {};

  if (parsed.name !== undefined) updates.name = parsed.name;
  if (parsed.price !== undefined) updates.price = parsed.price;
  if (parsed.isAvailable !== undefined) updates.isAvailable = parsed.isAvailable;
  if (parsed.stockQuantity !== undefined) updates.stockQuantity = parsed.stockQuantity;
  if (parsed.pictureUrl !== undefined) updates.pictureUrl = parsed.pictureUrl;

  const nextStock = parsed.stockQuantity ?? existing.stockQuantity;
  if (nextStock === 0) {
    updates.isAvailable = false;
  }

  await db.orm.public.Product.where({ id }).update(updates);
  const updated = await db.orm.public.Product.first({ id });
  return updated ? toSafeProduct(updated) : null;
}

export async function toggleProductAvailability(
  id: number
): Promise<SafeProduct | null> {
  const existing = await db.orm.public.Product.first({ id });
  if (!existing || existing.archivedAt !== null) return null;

  if (!existing.isAvailable && existing.stockQuantity === 0) return null;
  const newStatus = !existing.isAvailable;
  await db.orm.public.Product.where({ id }).update({ isAvailable: newStatus });
  const updated = await db.orm.public.Product.first({ id });
  return updated ? toSafeProduct(updated) : null;
}

export async function deleteOrArchiveProduct(id: number): Promise<DeleteProductResult> {
  return db.transaction(async (tx) => {
    const existing = await tx.orm.public.Product.first({ id });
    if (!existing || existing.archivedAt !== null) {
      return { ok: false, reason: "not_found" };
    }

    const { total } = await tx.orm.public.OrderItem.where({ productId: id }).aggregate((a) => ({
      total: a.count(),
    }));

    if (total > 0) {
      await tx.orm.public.Product.where({ id }).update({
        archivedAt: new Date(),
        isAvailable: false,
      });
      return { ok: true, mode: "archived", id };
    }

    await tx.orm.public.Product.where({ id }).delete();
    return { ok: true, mode: "deleted", id };
  });
}

export async function getProductById(id: number): Promise<SafeProduct | null> {
  const product = await db.orm.public.Product.first({ id });
  if (!product || product.archivedAt !== null) return null;
  return toSafeProduct(product);
}

export type ListProductsOptions = {
  search?: string;
  availableOnly?: boolean;
  limit?: number;
  cursor?: number;
};

export async function listProducts(options: ListProductsOptions = {}) {
  const limit =
    options.limit && options.limit > 0 ? Math.min(options.limit, 100) : 25;

  let query = db.orm.public.Product
    .where((p) => p.archivedAt.isNull())
    .orderBy((p) => p.id.asc());

  if (options.availableOnly !== undefined) {
    query = query.where((p) => p.isAvailable.eq(options.availableOnly!));
    if (options.availableOnly) query = query.where((p) => p.stockQuantity.gt(0));
  }

  if (options.cursor) {
    query = query.cursor({ id: options.cursor });
  }

  if (options.search) {
    const term = options.search.trim();
    if (term) {
      if (/^\d+$/.test(term)) {
        const byId = await db.orm.public.Product
          .where((product) => product.reference.eq(Number(term)));
        const activeByReference = await byId.where((product) => product.archivedAt.isNull()).first();
        if (
          activeByReference &&
          activeByReference.archivedAt === null &&
          (options.availableOnly === undefined ||
            activeByReference.isAvailable === options.availableOnly)
        ) {
          return { data: [toSafeProduct(activeByReference)], nextCursor: null };
        }
      }
      query = query.where((p) => p.name.ilike(`%${term}%`));
    }
  }

  const rows = await query.limit(limit + 1).all();
  const hasNextPage = rows.length > limit;
  const products = rows.slice(0, limit).map(toSafeProduct);

  return {
    data: products,
    nextCursor: hasNextPage ? products.at(-1)?.id ?? null : null,
  };
}
