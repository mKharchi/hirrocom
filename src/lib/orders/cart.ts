import type { SafeProduct } from "@/lib/products/types";

export type CartLine = {
  productId: number;
  quantity: number;
};

export const MAX_CART_QUANTITY = 999;

/**
 * Normalizes any numeric quantity input into a valid positive integer in `[1, MAX_CART_QUANTITY]`.
 * Non-finite, zero, negative, and NaN values safely fall back to `1`.
 */
export function normalizeCartQuantity(value: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 1;
  }
  const integer = Math.trunc(value);
  if (integer < 1) {
    return 1;
  }
  return Math.min(MAX_CART_QUANTITY, integer);
}

/** Finds an existing cart line by product ID. */
export function findCartLine(
  cart: readonly CartLine[],
  productId: number
): CartLine | undefined {
  return cart.find((line) => line.productId === productId);
}

/**
 * Adds `quantity` units (default 1) of `productId` to the cart, or increments
 * an existing line while capping at `MAX_CART_QUANTITY`.
 */
export function addToCart(
  cart: readonly CartLine[],
  productId: number,
  quantity = 1
): CartLine[] {
  if (!Number.isInteger(productId) || productId <= 0) {
    return [...cart];
  }
  const delta = normalizeCartQuantity(quantity);
  const existing = findCartLine(cart, productId);
  if (existing) {
    return cart.map((line) =>
      line.productId === productId
        ? { ...line, quantity: normalizeCartQuantity(line.quantity + delta) }
        : line
    );
  }
  return [...cart, { productId, quantity: delta }];
}

/** Increments an existing product line by 1, or inserts it with quantity 1. */
export function incrementCartLine(
  cart: readonly CartLine[],
  productId: number
): CartLine[] {
  return addToCart(cart, productId, 1);
}

/**
 * Decrements an existing product line by 1.
 * Removes the line completely when its quantity reaches 1 or below.
 */
export function decrementCartLine(
  cart: readonly CartLine[],
  productId: number
): CartLine[] {
  const existing = findCartLine(cart, productId);
  if (!existing) {
    return [...cart];
  }
  if (existing.quantity <= 1) {
    return removeFromCart(cart, productId);
  }
  return cart.map((line) =>
    line.productId === productId
      ? { ...line, quantity: normalizeCartQuantity(line.quantity - 1) }
      : line
  );
}

/** Updates an existing line's quantity, normalizing invalid numbers safely. */
export function setCartLineQuantity(
  cart: readonly CartLine[],
  productId: number,
  quantity: number
): CartLine[] {
  if (!findCartLine(cart, productId)) {
    return [...cart];
  }
  const normalized = normalizeCartQuantity(quantity);
  return cart.map((line) =>
    line.productId === productId ? { ...line, quantity: normalized } : line
  );
}

/** Removes a product line from the cart. */
export function removeFromCart(
  cart: readonly CartLine[],
  productId: number
): CartLine[] {
  return cart.filter((line) => line.productId !== productId);
}

/** Returns total unit count across all cart lines. */
export function getCartCount(cart: readonly CartLine[]): number {
  return cart.reduce((sum, line) => sum + normalizeCartQuantity(line.quantity), 0);
}

/**
 * Calculates a client-side preview subtotal from authoritative product records.
 * Any missing products or non-numeric prices are ignored safely.
 */
export function calculatePreviewSubtotal(
  cart: readonly CartLine[],
  products:
    | ReadonlyMap<number, Pick<SafeProduct, "price">>
    | readonly Pick<SafeProduct, "id" | "price">[]
): number {
  const byId: ReadonlyMap<number, Pick<SafeProduct, "price">> =
    products instanceof Map
      ? products
      : new Map(
          (products as readonly Pick<SafeProduct, "id" | "price">[]).map((p) => [
            p.id,
            p,
          ])
        );

  let centimes = 0;
  for (const line of cart) {
    const product = byId.get(line.productId);
    if (!product) continue;
    const unitPrice = Number(product.price);
    if (!Number.isFinite(unitPrice) || unitPrice < 0) continue;
    const qty = normalizeCartQuantity(line.quantity);
    centimes += Math.round(unitPrice * 100) * qty;
  }
  return centimes / 100;
}

/** Formats a numeric or string amount in Algerian Dinars using French locale grouping. */
export function formatOrderAmount(value: string | number): string {
  const amount = Number(value);
  if (!Number.isFinite(amount)) {
    return `${value} DA`;
  }
  return `${amount.toLocaleString("fr-FR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} DA`;
}

export type ReductionType = "NONE" | "PERCENTAGE" | "FIXED";

export type ReductionPreview = {
  subtotal: number;
  reductionAmount: number;
  total: number;
};

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function toFiniteNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Normalizes decimal comma and removes spaces from a user-entered reduction amount. */
export function normalizeReductionAmountInput(raw: string): string {
  return raw.replace(/\s/g, "").replace(",", ".");
}

/**
 * Computes a bounded client-side preview of the reduction amount and final total.
 * Never produces a negative total or a reduction larger than the subtotal.
 */
export function computeOrderReduction(
  subtotal: number,
  type: ReductionType,
  rawValue: string | number | null | undefined
): ReductionPreview {
  const base = Number.isFinite(subtotal) && subtotal > 0 ? round2(subtotal) : 0;
  const value = toFiniteNumber(rawValue);
  let reductionAmount = 0;

  if (type === "PERCENTAGE" && value !== null && value > 0) {
    reductionAmount = (base * Math.min(value, 100)) / 100;
  } else if (type === "FIXED" && value !== null && value > 0) {
    reductionAmount = Math.min(value, base);
  }

  const bounded = round2(Math.max(0, Math.min(reductionAmount, base)));
  return { subtotal: base, reductionAmount: bounded, total: round2(base - bounded) };
}

/** Validates a reduction input field against type bounds and current order subtotal. */
export function getReductionFieldError(
  type: ReductionType,
  raw: string,
  subtotal: number
): string | null {
  if (type === "NONE") return null;

  const trimmed = raw.trim();
  if (trimmed === "") return "Saisissez le montant de la réduction.";

  const value = Number(normalizeReductionAmountInput(trimmed));
  if (!Number.isFinite(value)) return "Le montant de la réduction est invalide.";
  if (value < 0) return "Le montant de la réduction doit être supérieur à 0.";
  if (type === "PERCENTAGE" && value > 100) {
    return "Le pourcentage de réduction ne peut pas dépasser 100 %.";
  }
  if (type === "FIXED" && value > subtotal) {
    return "Le montant de la réduction ne peut pas dépasser le sous-total.";
  }

  return null;
}

/** Formats a readable reduction label, e.g. "Réduction (500,00 DA)" or "Réduction (10 %)". */
export function formatReductionLabel(
  type: ReductionType | null,
  value: number | null
): string {
  if (value === null || !Number.isFinite(value)) return "Réduction";
  if (type === "PERCENTAGE") {
    return `Réduction (${value.toLocaleString("fr-FR", {
      maximumFractionDigits: 2,
    })} %)`;
  }
  if (type === "FIXED") return `Réduction (${formatOrderAmount(value)})`;
  return "Réduction";
}
