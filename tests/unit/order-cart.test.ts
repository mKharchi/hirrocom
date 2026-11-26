import { describe, expect, it } from "vitest";
import {
  MAX_CART_QUANTITY,
  addToCart,
  calculatePreviewSubtotal,
  computeOrderReduction,
  decrementCartLine,
  findCartLine,
  formatReductionLabel,
  getCartCount,
  getReductionFieldError,
  incrementCartLine,
  normalizeCartQuantity,
  normalizeReductionAmountInput,
  removeFromCart,
  setCartLineQuantity,
  type CartLine,
} from "@/lib/orders/cart";

describe("cart helpers", () => {
  it("adds a new product line without mutating existing cart", () => {
    const initial: CartLine[] = [];
    const next = addToCart(initial, 10, 1);

    expect(initial).toEqual([]);
    expect(next).toEqual([{ productId: 10, quantity: 1 }]);
  });

  it("increments quantity when adding an existing product", () => {
    const cart = addToCart([{ productId: 10, quantity: 2 }], 10, 1);
    expect(cart).toEqual([{ productId: 10, quantity: 3 }]);

    const incremented = incrementCartLine(cart, 10);
    expect(incremented).toEqual([{ productId: 10, quantity: 4 }]);
  });

  it("decrements quantity and removes the line when decrementing from 1", () => {
    const two = [{ productId: 10, quantity: 2 }, { productId: 20, quantity: 1 }];
    const one = decrementCartLine(two, 10);
    expect(one).toEqual([{ productId: 10, quantity: 1 }, { productId: 20, quantity: 1 }]);

    const removed = decrementCartLine(one, 10);
    expect(removed).toEqual([{ productId: 20, quantity: 1 }]);

    // Decrementing a missing product keeps cart unchanged.
    expect(decrementCartLine(removed, 999)).toEqual([{ productId: 20, quantity: 1 }]);
  });

  it("removes a line completely by productId", () => {
    const cart = [
      { productId: 1, quantity: 3 },
      { productId: 2, quantity: 1 },
    ];
    expect(removeFromCart(cart, 1)).toEqual([{ productId: 2, quantity: 1 }]);
    expect(findCartLine(cart, 2)).toEqual({ productId: 2, quantity: 1 });
    expect(findCartLine(cart, 999)).toBeUndefined();
  });

  it("normalizes invalid, negative, fractional, and oversized quantities safely", () => {
    expect(normalizeCartQuantity(Number.NaN)).toBe(1);
    expect(normalizeCartQuantity(Number.POSITIVE_INFINITY)).toBe(1);
    expect(normalizeCartQuantity(0)).toBe(1);
    expect(normalizeCartQuantity(-5)).toBe(1);
    expect(normalizeCartQuantity(3.9)).toBe(3);
    expect(normalizeCartQuantity(5000)).toBe(MAX_CART_QUANTITY);

    const base: CartLine[] = [{ productId: 5, quantity: 2 }];
    expect(setCartLineQuantity(base, 5, 0)).toEqual([{ productId: 5, quantity: 1 }]);
    expect(setCartLineQuantity(base, 5, -3)).toEqual([{ productId: 5, quantity: 1 }]);
    expect(setCartLineQuantity(base, 5, Number.NaN)).toEqual([{ productId: 5, quantity: 1 }]);
    expect(setCartLineQuantity(base, 5, 4.7)).toEqual([{ productId: 5, quantity: 4 }]);
    expect(setCartLineQuantity(base, 5, 2500)).toEqual([
      { productId: 5, quantity: MAX_CART_QUANTITY },
    ]);

    // Ignores non-positive or non-integer product IDs on add.
    expect(addToCart(base, 0)).toEqual(base);
    expect(addToCart(base, -1)).toEqual(base);
    expect(addToCart(base, 1.5)).toEqual(base);
  });

  it("computes cart count and preview subtotal strictly from known catalog product prices", () => {
    const cart: CartLine[] = [
      { productId: 101, quantity: 2 },
      { productId: 102, quantity: 3 },
      { productId: 999, quantity: 5 },
    ];
    const products = [
      { id: 101, price: "600.00" },
      { id: 102, price: "550.50" },
      { id: 103, price: "9999.00" },
    ];

    expect(getCartCount([{ productId: 101, quantity: 2 }, { productId: 102, quantity: 3 }])).toBe(5);
    expect(calculatePreviewSubtotal(cart, products)).toBe(2851.5);

    const asMap = new Map(products.map((p) => [p.id, p]));
    expect(calculatePreviewSubtotal(cart, asMap)).toBe(2851.5);
  });

  it("computes and validates fixed and percentage order reductions safely", () => {
    expect(normalizeReductionAmountInput(" 1 250,5 ")).toBe("1250.5");

    expect(computeOrderReduction(1000, "FIXED", "250")).toEqual({
      subtotal: 1000,
      reductionAmount: 250,
      total: 750,
    });
    expect(computeOrderReduction(1000, "FIXED", "1500")).toEqual({
      subtotal: 1000,
      reductionAmount: 1000,
      total: 0,
    });
    expect(computeOrderReduction(1000, "PERCENTAGE", "15")).toEqual({
      subtotal: 1000,
      reductionAmount: 150,
      total: 850,
    });

    expect(getReductionFieldError("FIXED", "0", 0)).toBeNull();
    expect(getReductionFieldError("FIXED", "", 600)).toBe(
      "Saisissez le montant de la réduction."
    );
    expect(getReductionFieldError("FIXED", "-10", 600)).toBe(
      "Le montant de la réduction doit être supérieur à 0."
    );
    expect(getReductionFieldError("FIXED", "700", 600)).toBe(
      "Le montant de la réduction ne peut pas dépasser le sous-total."
    );
    expect(getReductionFieldError("FIXED", "100,50", 600)).toBeNull();
    expect(formatReductionLabel("FIXED", 100)).toContain("100,00 DA");
  });
});
