import { NextResponse } from "next/server";
import { requireOrderManager } from "@/lib/auth/service";
import { shipAllReadyOrders } from "@/lib/orders/service";
import { handleApiError } from "@/lib/http";

export const runtime = "nodejs";

export async function POST() {
  try {
    const user = await requireOrderManager();

    const result = await shipAllReadyOrders(user.id);

    return NextResponse.json({ data: result });
  } catch (error) {
    return handleApiError(error);
  }
}
