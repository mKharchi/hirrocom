import { NextResponse } from "next/server";
import { requireCurrentUser } from "@/lib/auth/service";
import { canExportOrders } from "@/lib/auth/permissions";
import { AuthorizationError } from "@/lib/auth/types";
import { buildOrdersWorkbook } from "@/lib/orders/export";
import { listOrdersForExport } from "@/lib/orders/service";
import { parseOrderFilters } from "@/lib/orders/validation";
import { handleApiError } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await requireCurrentUser();
    if (!canExportOrders(user)) throw new AuthorizationError();

    const url = new URL(request.url);
    const filters = parseOrderFilters(url.searchParams);

    // Same filters as the list endpoint, without pagination.
    const orders = await listOrdersForExport({
      commercialId: filters.commercialId ?? filters.commercial,
      status: filters.status,
      search: filters.search,
      wilaya: filters.wilaya,
      from: filters.from,
      to: filters.to,
    });

    const workbook = await buildOrdersWorkbook(orders);
    const filename = `commandes-${new Date().toISOString().slice(0, 10)}.xlsx`;

    return new NextResponse(new Uint8Array(workbook), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(workbook.byteLength),
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
