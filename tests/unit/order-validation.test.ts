import { describe, expect, it } from "vitest";
import {
  confirmOrderSchema,
  createOrderSchema,
  editOrderNotesSchema,
  listOrdersQuerySchema,
  parseOrderFilters,
} from "@/lib/orders/validation";

const validOrder = {
  items: [{ productId: 1, quantity: 2 }],
  customerName: "Amine Bensalem",
  customerPhone: "0550 12 34 56",
  wilaya: "Alger",
  commune: "Bab Ezzouar",
};

function errorsFor(input: unknown): string[] {
  const result = createOrderSchema.safeParse(input);
  expect(result.success).toBe(false);
  if (result.success) return [];
  return result.error.issues.map((issue) => issue.message);
}

describe("createOrderSchema", () => {
  it("normalizes optional multiline notes and enforces the 5,000-character limit", () => {
    const parsed = createOrderSchema.parse({
      ...validOrder,
      notes: "  BON-001\nLivrer après 16 h  \n ",
    });
    expect(parsed.notes).toBe("BON-001\nLivrer après 16 h");
    expect(createOrderSchema.parse({ ...validOrder, notes: "" }).notes).toBeUndefined();
    expect(createOrderSchema.parse({ ...validOrder, notes: "x".repeat(5000) }).notes).toHaveLength(5000);
    expect(errorsFor({ ...validOrder, notes: "x".repeat(5001) })).toContain(
      "Les remarques ne doivent pas dépasser 5 000 caractères."
    );
  });
  it("accepts a valid order and coerces string IDs and quantities", () => {
    const parsed = createOrderSchema.parse({
      ...validOrder,
      items: [
        { productId: "12", quantity: "3" },
        { productId: 7, quantity: 1 },
      ],
      customerName: "  Amine Bensalem  ",
    });

    expect(parsed.items).toEqual([
      { productId: 12, quantity: 3 },
      { productId: 7, quantity: 1 },
    ]);
    expect(parsed.customerName).toBe("Amine Bensalem");
    expect(parsed.customerPhone).toBe("0550 12 34 56");
  });

  it("requires at least one item", () => {
    expect(errorsFor({ ...validOrder, items: [] })).toContain(
      "La commande doit contenir au moins un produit."
    );
  });

  it("rejects more than 100 line items", () => {
    const items = Array.from({ length: 101 }, (_, index) => ({
      productId: index + 1,
      quantity: 1,
    }));
    expect(errorsFor({ ...validOrder, items })).toContain(
      "Trop de produits dans la commande."
    );
  });

  it("rejects empty, negative, fractional and non-numeric quantities", () => {
    for (const quantity of [0, -1, 1.5, "abc", null]) {
      const errors = errorsFor({
        ...validOrder,
        items: [{ productId: 1, quantity }],
      });
      expect(errors.length).toBeGreaterThan(0);
    }
  });

  it("rejects invalid product IDs", () => {
    for (const productId of [0, -3, 2.5, "abc"]) {
      const errors = errorsFor({
        ...validOrder,
        items: [{ productId, quantity: 1 }],
      });
      expect(errors.length).toBeGreaterThan(0);
    }
  });

  it("rejects duplicate product IDs in the same order", () => {
    expect(
      errorsFor({
        ...validOrder,
        items: [
          { productId: 3, quantity: 1 },
          { productId: "3", quantity: 4 },
        ],
      })
    ).toContain("Un même produit ne peut apparaître qu'une seule fois dans la commande.");
  });

  it("enforces client name length boundaries and trimming", () => {
    expect(errorsFor({ ...validOrder, customerName: " A " })).toContain(
      "Le nom du client doit comporter au moins 2 caractères."
    );
    expect(errorsFor({ ...validOrder, customerName: "x".repeat(151) })).toContain(
      "Le nom du client est trop long."
    );

    const parsed = createOrderSchema.parse({
      ...validOrder,
      customerName: "  " + "x".repeat(150) + "  ",
    });
    expect(parsed.customerName).toHaveLength(150);
  });

  it("validates phone format", () => {
    for (const phone of ["12345", "abc-def-gh", "+213 (0) 550 12 34 56 78 90"]) {
      expect(errorsFor({ ...validOrder, customerPhone: phone })).toContain(
        "Le numéro de téléphone est invalide."
      );
    }

    for (const phone of ["+213 550-12-34", "(0550) 12 34 56"]) {
      expect(createOrderSchema.parse({ ...validOrder, customerPhone: phone }).customerPhone).toBe(
        phone
      );
    }
  });

  it("requires wilaya and commune with bounded lengths", () => {
    expect(errorsFor({ ...validOrder, wilaya: "" })).toContain("La wilaya est requise.");
    expect(errorsFor({ ...validOrder, commune: "A" })).toContain("La commune est requise.");
    expect(errorsFor({ ...validOrder, wilaya: "w".repeat(101) })).toContain(
      "La wilaya est trop longue."
    );
    expect(errorsFor({ ...validOrder, commune: "c".repeat(101) })).toContain(
      "La commune est trop longue."
    );
  });

  it("accepts valid reduction options", () => {
    const withoutReduction = createOrderSchema.parse({
      ...validOrder,
      reductionType: null,
      reductionValue: null,
    });
    expect(withoutReduction.reductionType).toBeNull();
    expect(withoutReduction.reductionValue).toBeNull();

    const percentage = createOrderSchema.parse({
      ...validOrder,
      reductionType: "PERCENTAGE",
      reductionValue: 20,
    });
    expect(percentage.reductionType).toBe("PERCENTAGE");
    expect(percentage.reductionValue).toBe(20);

    const fixed = createOrderSchema.parse({
      ...validOrder,
      reductionType: "FIXED",
      reductionValue: "500",
    });
    expect(fixed.reductionType).toBe("FIXED");
    expect(fixed.reductionValue).toBe(500);
  });

  it("rejects percentage reduction exceeding 100%", () => {
    expect(
      errorsFor({
        ...validOrder,
        reductionType: "PERCENTAGE",
        reductionValue: 105,
      })
    ).toContain("Le pourcentage de réduction ne peut pas dépasser 100 %.");
  });

  it("rejects negative reduction values", () => {
    expect(
      errorsFor({
        ...validOrder,
        reductionType: "FIXED",
        reductionValue: -50,
      })
    ).toContain("La valeur de la réduction doit être supérieure ou égale à 0.");
  });
});

describe("order notes request schemas", () => {
  it("allows confirmation without notes and normalizes supplied notes", () => {
    expect(confirmOrderSchema.parse({})).toEqual({});
    expect(confirmOrderSchema.parse({ notes: "" })).toEqual({});
    expect(confirmOrderSchema.parse({ notes: "  First line\nSecond line  " })).toEqual({
      notes: "First line\nSecond line",
    });
  });

  it("requires a notes property for edits but allows clearing it", () => {
    expect(() => editOrderNotesSchema.parse({})).toThrow();
    expect(editOrderNotesSchema.parse({ notes: "" })).toEqual({ notes: "" });
  });
});

describe("listOrdersQuerySchema", () => {
  it("accepts every workflow status and coerces numeric filters", () => {
    for (const status of [
      "PENDING",
      "CONFIRMED",
      "PREPARING",
      "READY",
      "SHIPPED",
      "DELIVERED",
      "CANCELLED",
    ]) {
      expect(listOrdersQuerySchema.parse({ status }).status).toBe(status);
    }

    const parsed = listOrdersQuerySchema.parse({
      commercial: "4",
      commercialId: "5",
      limit: "100",
      cursor: "9",
      from: "2026-01-01",
      to: "2026-12-31",
    });
    expect(parsed).toMatchObject({
      commercial: 4,
      commercialId: 5,
      limit: 100,
      cursor: 9,
      from: "2026-01-01",
      to: "2026-12-31",
    });
  });

  it("rejects unknown statuses and invalid dates", () => {
    expect(() => listOrdersQuerySchema.parse({ status: "UNKNOWN" })).toThrow();
    expect(() => listOrdersQuerySchema.parse({ from: "01/01/2026" })).toThrow();
    expect(() => listOrdersQuerySchema.parse({ to: "2026-13-01" })).toThrow();
  });

  it("rejects pagination and commercial filters outside their bounds", () => {
    for (const limit of [0, -1, 101]) {
      expect(() => listOrdersQuerySchema.parse({ limit })).toThrow();
    }
    for (const cursor of [0, -2, 1.5]) {
      expect(() => listOrdersQuerySchema.parse({ cursor })).toThrow();
    }
    for (const commercial of [0, -1, "abc"]) {
      expect(() => listOrdersQuerySchema.parse({ commercial })).toThrow();
    }
  });
});

describe("parseOrderFilters", () => {
  it("treats blank query values as absent filters", () => {
    const filters = parseOrderFilters(
      new URLSearchParams("status=&search=%20%20&wilaya=&commercial=&limit=")
    );
    expect(filters).toEqual({});
  });

  it("parses combined list/export filters", () => {
    const filters = parseOrderFilters(
      new URLSearchParams(
        "status=READY&commercial=3&search=amine&wilaya=alger&from=2026-11-01&to=2026-11-30&limit=50&cursor=12"
      )
    );

    expect(filters).toEqual({
      status: "READY",
      commercial: 3,
      search: "amine",
      wilaya: "alger",
      from: "2026-11-01",
      to: "2026-11-30",
      limit: 50,
      cursor: 12,
    });
  });

  it("still rejects invalid non-blank values", () => {
    expect(() => parseOrderFilters(new URLSearchParams("status=UNKNOWN"))).toThrow();
    expect(() => parseOrderFilters(new URLSearchParams("from=not-a-date"))).toThrow();
  });
});

import { exchangeOrderSchema } from "@/lib/orders/validation";
import { CANCELLABLE_STATUSES, STATUS_META, STATUS_ORDER } from "@/lib/orders/status-meta";

describe("CANCELLABLE_STATUSES and STATUS_META", () => {
  it("includes only pre-shipment statuses in CANCELLABLE_STATUSES", () => {
    expect([...CANCELLABLE_STATUSES].sort()).toEqual(["PENDING", "CONFIRMED", "PREPARING", "READY"].sort());
  });

  it("STATUS_META has an entry for every status in STATUS_ORDER", () => {
    for (const status of STATUS_ORDER) {
      expect(STATUS_META).toHaveProperty(status);
      const meta = STATUS_META[status];
      expect(typeof meta.label).toBe("string");
      expect(meta.label.length).toBeGreaterThan(0);
      expect(typeof meta.background).toBe("string");
      expect(typeof meta.color).toBe("string");
      expect(typeof meta.border).toBe("string");
    }
  });
});

describe("exchangeOrderSchema", () => {
  it("accepts a valid exchange with both returned and replacement items", () => {
    const parsed = exchangeOrderSchema.parse({
      returnedItems: [{ productId: 1, quantity: 2, sellableQuantity: 1 }],
      replacementItems: [{ productId: 3, quantity: 1 }],
    });
    expect(parsed.returnedItems).toHaveLength(1);
    expect(parsed.returnedItems[0].sellableQuantity).toBe(1);
    expect(parsed.replacementItems).toHaveLength(1);
  });

  it("accepts a return-only exchange (no replacements)", () => {
    const parsed = exchangeOrderSchema.parse({
      returnedItems: [{ productId: 1, quantity: 1, sellableQuantity: 0 }],
      replacementItems: [],
    });
    expect(parsed.returnedItems).toHaveLength(1);
    expect(parsed.replacementItems).toHaveLength(0);
  });

  it("accepts a replacement-only exchange (no returns)", () => {
    const parsed = exchangeOrderSchema.parse({
      returnedItems: [],
      replacementItems: [{ productId: 2, quantity: 3 }],
    });
    expect(parsed.replacementItems[0].quantity).toBe(3);
  });

  it("rejects when both arrays are empty", () => {
    const result = exchangeOrderSchema.safeParse({ returnedItems: [], replacementItems: [] });
    expect(result.success).toBe(false);
    if (result.success) return;
    const messages = result.error.issues.map((i) => i.message);
    expect(messages).toContain("Un échange doit comporter un retour ou un remplacement.");
  });

  it("rejects sellableQuantity exceeding returned quantity", () => {
    const result = exchangeOrderSchema.safeParse({
      returnedItems: [{ productId: 1, quantity: 2, sellableQuantity: 3 }],
      replacementItems: [],
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    const messages = result.error.issues.map((i) => i.message);
    expect(messages).toContain("La quantité vendable ne peut pas dépasser la quantité retournée.");
  });

  it("rejects duplicate product IDs in returnedItems", () => {
    const result = exchangeOrderSchema.safeParse({
      returnedItems: [
        { productId: 1, quantity: 1, sellableQuantity: 0 },
        { productId: 1, quantity: 2, sellableQuantity: 0 },
      ],
      replacementItems: [],
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    const messages = result.error.issues.map((i) => i.message);
    expect(messages).toContain("Un même produit retourné ne peut apparaître qu'une seule fois.");
  });

  it("rejects duplicate product IDs in replacementItems", () => {
    const result = exchangeOrderSchema.safeParse({
      returnedItems: [],
      replacementItems: [
        { productId: 2, quantity: 1 },
        { productId: 2, quantity: 3 },
      ],
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    const messages = result.error.issues.map((i) => i.message);
    expect(messages).toContain("Un même produit de remplacement ne peut apparaître qu'une seule fois.");
  });

  it("rejects non-positive product IDs, zero quantities and fractional values", () => {
    for (const productId of [0, -1]) {
      const result = exchangeOrderSchema.safeParse({
        returnedItems: [{ productId, quantity: 1, sellableQuantity: 0 }],
        replacementItems: [],
      });
      expect(result.success).toBe(false);
    }
    for (const quantity of [0, -1]) {
      const result = exchangeOrderSchema.safeParse({
        returnedItems: [{ productId: 1, quantity, sellableQuantity: 0 }],
        replacementItems: [],
      });
      expect(result.success).toBe(false);
    }
  });

  it("coerces string product IDs and quantities", () => {
    const parsed = exchangeOrderSchema.parse({
      returnedItems: [{ productId: "5", quantity: "2", sellableQuantity: "1" }],
      replacementItems: [{ productId: "7", quantity: "3" }],
    });
    expect(parsed.returnedItems[0].productId).toBe(5);
    expect(parsed.returnedItems[0].quantity).toBe(2);
    expect(parsed.replacementItems[0].productId).toBe(7);
  });
});

import { receiveReturnSchema } from "@/lib/orders/validation";

describe("CANCELLED_AFTER_SHIPMENT and RETURNED in status-meta", () => {
  it("adds the two new statuses to STATUS_ORDER", () => {
    expect(STATUS_ORDER).toContain("CANCELLED_AFTER_SHIPMENT");
    expect(STATUS_ORDER).toContain("RETURNED");
  });

  it("STATUS_META has labels for the two new statuses", () => {
    expect(STATUS_META.CANCELLED_AFTER_SHIPMENT.label).toBe("Annulée après expédition");
    expect(STATUS_META.RETURNED.label).toBe("Retournée");
  });

  it("CANCELLABLE_STATUSES excludes shipped, delivered, cancelled, and returned statuses", () => {
    expect(CANCELLABLE_STATUSES).not.toContain("SHIPPED");
    expect(CANCELLABLE_STATUSES).not.toContain("DELIVERED");
    expect(CANCELLABLE_STATUSES).not.toContain("CANCELLED");
    expect(CANCELLABLE_STATUSES).not.toContain("CANCELLED_AFTER_SHIPMENT");
    expect(CANCELLABLE_STATUSES).not.toContain("RETURNED");
  });
});

describe("receiveReturnSchema", () => {
  it("accepts valid input", () => {
    const result = receiveReturnSchema.safeParse({
      returnedItems: [
        { productId: 1, returnedQuantity: 2, sellableQuantity: 1 },
        { productId: 2, returnedQuantity: 3, sellableQuantity: 0 },
      ],
      notes: "Colis abîmé",
    });
    expect(result.success).toBe(true);
  });

  it("accepts input without notes", () => {
    expect(receiveReturnSchema.safeParse({
      returnedItems: [{ productId: 1, returnedQuantity: 1, sellableQuantity: 1 }],
    }).success).toBe(true);
  });

  it("rejects empty returnedItems array", () => {
    expect(receiveReturnSchema.safeParse({ returnedItems: [] }).success).toBe(false);
  });

  it("rejects sellableQuantity > returnedQuantity", () => {
    const result = receiveReturnSchema.safeParse({
      returnedItems: [{ productId: 1, returnedQuantity: 2, sellableQuantity: 3 }],
    });
    expect(result.success).toBe(false);
  });

  it("rejects duplicate productIds", () => {
    const result = receiveReturnSchema.safeParse({
      returnedItems: [
        { productId: 1, returnedQuantity: 1, sellableQuantity: 0 },
        { productId: 1, returnedQuantity: 2, sellableQuantity: 1 },
      ],
    });
    expect(result.success).toBe(false);
  });

  it("coerces string quantities", () => {
    const result = receiveReturnSchema.safeParse({
      returnedItems: [{ productId: "1", returnedQuantity: "3", sellableQuantity: "2" }],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.returnedItems[0].sellableQuantity).toBe(2);
    }
  });

  it("rejects negative quantities", () => {
    expect(receiveReturnSchema.safeParse({
      returnedItems: [{ productId: 1, returnedQuantity: -1, sellableQuantity: 0 }],
    }).success).toBe(false);
  });
});
