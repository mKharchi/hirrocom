import { NextResponse } from "next/server";
import { requireCurrentUser } from "@/lib/auth/service";
import { markNotificationRead } from "@/lib/notifications/service";
import { apiError, handleApiError } from "@/lib/http";

export const runtime = "nodejs";

type RouteParams = {
  params: Promise<{ id: string }>;
};

export async function PATCH(_request: Request, { params }: RouteParams) {
  try {
    const user = await requireCurrentUser();
    const { id } = await params;
    const numericId = Number(id);

    if (!Number.isInteger(numericId) || numericId <= 0) {
      return apiError(400, "Identifiant de notification invalide.");
    }

    const result = await markNotificationRead(user.id, numericId);
    if (!result.ok) {
      return apiError(404, "Notification non trouvée.");
    }

    return NextResponse.json({ data: result.notification });
  } catch (error) {
    return handleApiError(error);
  }
}
