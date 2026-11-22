import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/service";
import { shipAllReadyOrders } from "@/lib/orders/service";
import { handleApiError } from "@/lib/http";

export const runtime = "nodejs";

export async function POST() {
  try {
    await requireAdmin();

    const result = await shipAllReadyOrders();

    return NextResponse.json({ data: result });
  } catch (error) {
    return handleApiError(error);
  }
}
