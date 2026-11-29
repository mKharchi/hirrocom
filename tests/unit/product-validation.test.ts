import { describe, expect, it } from "vitest";
import { createProductSchema, updateProductSchema } from "@/lib/products/validation";

describe("product validation schemas", () => {
  it("accepts a valid product creation input with integer reference and price", () => {
    const input = {
      reference: 101,
      name: "Café Arabica 250g",
      price: "650.00",
      isAvailable: true,
      pictureUrl: "https://example.com/cafe.jpg",
    };
    const parsed = createProductSchema.parse(input);
    expect(parsed.reference).toBe(101);
    expect(parsed.name).toBe("Café Arabica 250g");
    expect(parsed.price).toBe("650.00");
    expect(parsed.isAvailable).toBe(true);
    expect(parsed.pictureUrl).toBe("https://example.com/cafe.jpg");
  });

  it("coerces numeric prices and formats empty pictureUrl to null", () => {
    const parsed = createProductSchema.parse({
      reference: "42",
      name: " Thé Vert ",
      price: 450,
      pictureUrl: "",
    });
    expect(parsed.reference).toBe(42);
    expect(parsed.name).toBe("Thé Vert");
    expect(parsed.price).toBe("450.00");
    expect(parsed.pictureUrl).toBeNull();
    expect(parsed.isAvailable).toBe(true);
  });

  it("rejects non-positive, non-integer IDs and short names", () => {
    expect(() =>
      createProductSchema.parse({
        reference: -5,
        name: "Test",
        price: "100.00",
      })
    ).toThrow();

    expect(() =>
      createProductSchema.parse({
        reference: 1.5,
        name: "Test",
        price: "100.00",
      })
    ).toThrow();

    expect(() =>
      createProductSchema.parse({
        reference: 10,
        name: "A",
        price: "100.00",
      })
    ).toThrow();
  });

  it("rejects invalid prices (zero, negative, or invalid format)", () => {
    expect(() =>
      createProductSchema.parse({
        reference: 1,
        name: "Produit A",
        price: "0",
      })
    ).toThrow();

    expect(() =>
      createProductSchema.parse({
        reference: 1,
        name: "Produit B",
        price: "-50.00",
      })
    ).toThrow();

    expect(() =>
      createProductSchema.parse({
        reference: 1,
        name: "Produit C",
        price: "invalid",
      })
    ).toThrow();
  });

  it("allows partial updates via updateProductSchema", () => {
    const partial = updateProductSchema.parse({
      name: "Nouveau Nom",
      price: "1500.50",
    });
    expect(partial.name).toBe("Nouveau Nom");
    expect(partial.price).toBe("1500.50");
    expect(partial.isAvailable).toBeUndefined();
  });
});
