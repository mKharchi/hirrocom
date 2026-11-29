import { NextResponse } from "next/server";
import { requireOrderManager } from "@/lib/auth/service";
import { claimOrder, markOrderReady, cancelOrder, shipOrder, confirmOrder } from "@/lib/orders/service";
import { apiError, handleApiError, jsonBody } from "@/lib/http";
import { z } from "zod";
import { bonNumberSchema } from "@/lib/orders/validation";

export const runtime = "nodejs";

type RouteParams = {
  params: Promise<{ id: string }>;
};

const statusSchema = z.object({
  status: z.enum(["CONFIRMED", "PREPARING", "READY", "SHIPPED", "CANCELLED"]),
  bonNumber: bonNumberSchema.optional(),
});

export async function PATCH(request: Request, { params }: RouteParams) {
  try {
    const user = await requireOrderManager();

    const { id } = await params;
    const numericId = Number(id);

    if (!Number.isInteger(numericId) || numericId <= 0) {
      return apiError(400, "Identifiant de commande invalide.");
    }

    const body = statusSchema.parse(await jsonBody(request));
    const { status } = body;

    let result;
    switch (status) {
      case "CONFIRMED":
        if (!body.bonNumber) return apiError(422, "Le numéro de bon est requis.");
        result = await confirmOrder(numericId, { id: user.id, role: user.role }, body.bonNumber);
        break;
      case "PREPARING":
        result = await claimOrder(numericId, user.id);
        break;
      case "READY":
        result = await markOrderReady(numericId, user.id);
        break;
      case "SHIPPED":
        result = await shipOrder(numericId, user.id);
        break;
      case "CANCELLED":
        result = await cancelOrder(numericId, { id: user.id, role: user.role });
        break;
    }

    if (!result.ok) {
      if (result.reason === "not_found") {
        return apiError(404, "Commande non trouvée.");
      }
      if (result.reason === "forbidden") {
        return apiError(403, "Transition non autorisée pour ce rôle.");
      }
      return apiError(409, "Transition impossible depuis le statut actuel.");
    }

    return NextResponse.json({ data: result.order });
  } catch (error) {
    return handleApiError(error);
  }
}
