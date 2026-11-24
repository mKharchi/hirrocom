import { NextResponse } from "next/server";
import { requireOrderManager } from "@/lib/auth/service";
import { shipAllReadyOrders } from "@/lib/orders/service";
import { handleApiError } from "@/lib/http";

export const runtime = "nodejs";

export async function POST() {
  try {
    await requireOrderManager();

    const result = await shipAllReadyOrders();

    return NextResponse.json({ data: result });
  } catch (error) {
    return handleApiError(error);
  }
}
