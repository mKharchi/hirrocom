import { db } from "@/prisma/db";
import type { SafeProduct } from "./types";
import {
  createProductSchema,
  updateProductSchema,
  type CreateProductInput,
  type UpdateProductInput,
} from "./validation";

function toSafeProduct(product: {
  id: number;
  name: string;
  price: string;
  isAvailable: boolean;
  pictureUrl: string | null;
  createdById: number | null;
  createdAt: Date;
  updatedAt: Date;
}): SafeProduct {
  return {
    id: product.id,
    name: product.name,
    price: product.price,
    isAvailable: product.isAvailable,
    pictureUrl: product.pictureUrl,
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
  const existing = await db.orm.public.Product.first({ id: parsed.id });
  if (existing) return null;

  const product = await db.orm.public.Product.create({
    id: parsed.id,
    name: parsed.name,
    price: parsed.price,
    isAvailable: parsed.isAvailable,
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
  if (!existing) return null;

  const updates: Partial<{
    name: string;
    price: string;
    isAvailable: boolean;
    pictureUrl: string | null;
  }> = {};

  if (parsed.name !== undefined) updates.name = parsed.name;
  if (parsed.price !== undefined) updates.price = parsed.price;
  if (parsed.isAvailable !== undefined) updates.isAvailable = parsed.isAvailable;
  if (parsed.pictureUrl !== undefined) updates.pictureUrl = parsed.pictureUrl;

  await db.orm.public.Product.where({ id }).update(updates);
  const updated = await db.orm.public.Product.first({ id });
  return updated ? toSafeProduct(updated) : null;
}

export async function toggleProductAvailability(
  id: number
): Promise<SafeProduct | null> {
  const existing = await db.orm.public.Product.first({ id });
  if (!existing) return null;

  const newStatus = !existing.isAvailable;
  await db.orm.public.Product.where({ id }).update({ isAvailable: newStatus });
  const updated = await db.orm.public.Product.first({ id });
  return updated ? toSafeProduct(updated) : null;
}

export async function getProductById(id: number): Promise<SafeProduct | null> {
  const product = await db.orm.public.Product.first({ id });
  return product ? toSafeProduct(product) : null;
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

  let query = db.orm.public.Product.orderBy((p) => p.id.asc());

  if (options.availableOnly !== undefined) {
    query = query.where((p) => p.isAvailable.eq(options.availableOnly!));
  }

  if (options.cursor) {
    query = query.cursor({ id: options.cursor });
  }

  if (options.search) {
    const term = options.search.trim();
    if (term) {
      if (/^\d+$/.test(term)) {
        const byId = await db.orm.public.Product.first({ id: Number(term) });
        if (
          byId &&
          (options.availableOnly === undefined ||
            byId.isAvailable === options.availableOnly)
        ) {
          return { data: [toSafeProduct(byId)], nextCursor: null };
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
