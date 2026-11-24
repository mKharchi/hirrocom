import { NextResponse } from "next/server";
import { requireOrderManager } from "@/lib/auth/service";
import { markOrderReady } from "@/lib/orders/service";
import { apiError, handleApiError } from "@/lib/http";

export const runtime = "nodejs";

type RouteParams = {
  params: Promise<{ id: string }>;
};

export async function PATCH(_request: Request, { params }: RouteParams) {
  try {
    const user = await requireOrderManager();

    const { id } = await params;
    const numericId = Number(id);

    if (!Number.isInteger(numericId) || numericId <= 0) {
      return apiError(400, "Identifiant de commande invalide.");
    }

    const result = await markOrderReady(numericId, user.id);

    if (!result.ok) {
      if (result.reason === "not_found") {
        return apiError(404, "Commande non trouvée.");
      }
      if (result.reason === "forbidden") {
        return apiError(
          403,
          "Seul le commercial ayant pris en charge cette commande peut la marquer prête."
        );
      }
      return apiError(409, "Cette commande n'est plus en préparation.");
    }

    return NextResponse.json({ data: result.order });
  } catch (error) {
    return handleApiError(error);
  }
}
