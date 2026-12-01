import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { buildOrdersWorkbook } from "@/lib/orders/export";
import type { SafeOrder } from "@/lib/orders/types";

function makeOrder(overrides: Partial<SafeOrder> = {}): SafeOrder {
  return {
    id: 42,
    commercialId: 2,
    commercial: { id: 2, name: "Yasmine Kaci", username: "yasmine" },
    preparedById: 3,
    preparedBy: { id: 3, name: "Karim Belkacem", username: "karim" },
    customerName: "Amine Bensalem",
    customerPhone: "0550 12 34 56",
    wilaya: "Alger",
    commune: "Bab Ezzouar",
    subtotalAmount: "1750.00",
    reductionType: null,
    reductionValue: null,
    reductionAmount: "0.00",
    totalAmount: "1750.00",
    status: "READY",
    notes: "BON-2026-001\nLivrer après 16 h",
    items: [
      {
        id: 1,
        productId: 10,
        productReference: 10,
        productName: "Café Arabica 250g",
        quantity: 2,
        unitPrice: "600.00",
      },
      {
        id: 2,
        productId: 11,
        productReference: 11,
        productName: "Thé Vert 100g",
        quantity: 1,
        unitPrice: "550.00",
      },
    ],
    createdAt: new Date("2026-11-20T10:30:00.000Z"),
    updatedAt: new Date("2026-11-20T11:00:00.000Z"),
    ...overrides,
  };
}

describe("buildOrdersWorkbook", () => {
  it("writes one order row and one row per line item", async () => {
    const buffer = await buildOrdersWorkbook([makeOrder()]);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as never);

    const ordersSheet = workbook.getWorksheet("Commandes");
    const itemsSheet = workbook.getWorksheet("Lignes");
    expect(ordersSheet).toBeDefined();
    expect(itemsSheet).toBeDefined();
    expect(ordersSheet!.rowCount).toBe(2);
    expect(itemsSheet!.rowCount).toBe(3);

    expect(ordersSheet!.getRow(1).getCell(1).value).toBe("N° commande");
    expect(ordersSheet!.getRow(1).getCell(2).value).toBe("Notes / remarques");
    const row = ordersSheet!.getRow(2);
    expect(row.getCell(1).value).toBe(42);
    expect(row.getCell(2).value).toBe("BON-2026-001\nLivrer après 16 h");
    expect(row.getCell(4).value).toBe("Amine Bensalem");
    expect(row.getCell(5).value).toBe("0550 12 34 56");
    expect(row.getCell(8).value).toBe("Yasmine Kaci");
    expect(row.getCell(9).value).toBe("Karim Belkacem");
    expect(row.getCell(10).value).toBe(1750);
    expect(row.getCell(11).value).toBe("Prête");

    expect(itemsSheet!.getRow(2).getCell(2).value).toBe("Café Arabica 250g");
    expect(itemsSheet!.getRow(2).getCell(6).value).toBe(1200);
    expect(itemsSheet!.getRow(3).getCell(2).value).toBe("Thé Vert 100g");
    expect(itemsSheet!.getRow(3).getCell(6).value).toBe(550);
  });

  it("falls back to the username when a user has no display name", async () => {
    const buffer = await buildOrdersWorkbook([
      makeOrder({
        status: "CANCELLED",
        commercial: { id: 2, name: "   ", username: "yasmine" },
        preparedBy: null,
        totalAmount: "0.00",
        items: [],
      }),
    ]);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as never);
    const ordersSheet = workbook.getWorksheet("Commandes")!;

    expect(ordersSheet.getRow(2).getCell(8).value).toBe("yasmine");
    expect(ordersSheet.getRow(2).getCell(9).value).toBe("");
    expect(ordersSheet.getRow(2).getCell(11).value).toBe("Annulée");
    expect(workbook.getWorksheet("Lignes")!.rowCount).toBe(1);
  });

  it("handles an empty order list with headers only", async () => {
    const buffer = await buildOrdersWorkbook([]);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as never);

    expect(workbook.getWorksheet("Commandes")!.rowCount).toBe(1);
    expect(workbook.getWorksheet("Lignes")!.rowCount).toBe(1);
  });
});
