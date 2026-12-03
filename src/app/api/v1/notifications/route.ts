import { NextResponse } from "next/server";
import { requireCurrentUser } from "@/lib/auth/service";
import { listNotifications } from "@/lib/notifications/service";
import { parseNotificationFilters } from "@/lib/notifications/validation";
import { handleApiError } from "@/lib/http";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const user = await requireCurrentUser();
    const { searchParams } = new URL(request.url);
    const filters = parseNotificationFilters(searchParams);

    const result = await listNotifications(user.id, filters);
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}
