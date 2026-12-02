import ExcelJS from "exceljs";
import type { SafeOrder } from "./types";

const STATUS_LABELS: Record<SafeOrder["status"], string> = {
  PENDING: "En attente",
  CONFIRMED: "Confirmée",
  PREPARING: "En préparation",
  READY: "Prête",
  SHIPPED: "Expédiée",
  DELIVERED: "Livrée",
  CANCELLED: "Annulée",
  CANCELLED_AFTER_SHIPMENT: "Annulée après expédition",
  RETURNED: "Retournée",
};

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function formatDateTime(value: Date | string) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function userName(user: SafeOrder["commercial"]): string {
  if (!user) return "";
  return user.name?.trim() ? user.name : user.username;
}

/**
 * Builds the admin orders spreadsheet: one row per order on the first sheet,
 * plus one row per order line on a second sheet.
 */
export async function buildOrdersWorkbook(orders: SafeOrder[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Hirrocom";
  workbook.created = new Date();

  const ordersSheet = workbook.addWorksheet("Commandes", {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  ordersSheet.columns = [
    { header: "N° commande", key: "id", width: 14 },
    { header: "Notes / remarques", key: "notes", width: 45 },
    { header: "Date", key: "createdAt", width: 20 },
    { header: "Client", key: "customerName", width: 28 },
    { header: "Téléphone", key: "customerPhone", width: 18 },
    { header: "Wilaya", key: "wilaya", width: 18 },
    { header: "Commune", key: "commune", width: 20 },
    { header: "Commercial", key: "commercial", width: 22 },
    { header: "Préparateur", key: "preparedBy", width: 22 },
    {
      header: "Total (DA)",
      key: "totalAmount",
      width: 14,
      style: { numFmt: "#,##0.00" },
    },
    { header: "Statut", key: "status", width: 16 },
  ];

  ordersSheet.getRow(1).font = { bold: true };
  ordersSheet.autoFilter = { from: "A1", to: "K1" };

  for (const order of orders) {
    ordersSheet.addRow({
      id: order.id,
      notes: order.notes ?? "",
      createdAt: formatDateTime(order.createdAt),
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      wilaya: order.wilaya,
      commune: order.commune,
      commercial: userName(order.commercial),
      preparedBy: userName(order.preparedBy),
      totalAmount: Number(order.totalAmount),
      status: STATUS_LABELS[order.status] ?? order.status,
    });
  }

  ordersSheet.getColumn("notes").alignment = { wrapText: true, vertical: "top" };

  const itemsSheet = workbook.addWorksheet("Lignes", {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  itemsSheet.columns = [
    { header: "N° commande", key: "orderId", width: 14 },
    { header: "Produit", key: "productName", width: 32 },
    { header: "Référence", key: "productReference", width: 14 },
    { header: "Quantité", key: "quantity", width: 12 },
    {
      header: "Prix unitaire (DA)",
      key: "unitPrice",
      width: 18,
      style: { numFmt: "#,##0.00" },
    },
    {
      header: "Total ligne (DA)",
      key: "lineTotal",
      width: 18,
      style: { numFmt: "#,##0.00" },
    },
  ];

  itemsSheet.getRow(1).font = { bold: true };
  itemsSheet.autoFilter = { from: "A1", to: "F1" };

  for (const order of orders) {
    for (const item of order.items) {
      itemsSheet.addRow({
        orderId: order.id,
        productName: item.productName,
        productReference: item.productReference,
        quantity: item.quantity,
        unitPrice: Number(item.unitPrice),
        lineTotal: Number(item.unitPrice) * item.quantity,
      });
    }
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer as ArrayBuffer);
}
