import { NextResponse } from "next/server";
import { requireCurrentUser } from "@/lib/auth/service";
import { markAllNotificationsRead } from "@/lib/notifications/service";
import { handleApiError } from "@/lib/http";

export const runtime = "nodejs";

export async function POST() {
  try {
    const user = await requireCurrentUser();
    const result = await markAllNotificationsRead(user.id);
    return NextResponse.json({ data: result });
  } catch (error) {
    return handleApiError(error);
  }
}
