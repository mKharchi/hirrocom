import { NextResponse } from "next/server";
import { requireCurrentUser } from "@/lib/auth/service";
import { receiveReturn } from "@/lib/orders/service";
import { receiveReturnSchema } from "@/lib/orders/validation";
import { apiError, handleApiError, jsonBody } from "@/lib/http";

export const runtime = "nodejs";

type RouteParams = {
  params: Promise<{ id: string }>;
};

export async function POST(request: Request, { params }: RouteParams) {
  try {
    const user = await requireCurrentUser();
    const { id } = await params;
    const numericId = Number(id);
    if (!Number.isInteger(numericId) || numericId <= 0) {
      return apiError(400, "Identifiant de commande invalide.");
    }

    const input = receiveReturnSchema.parse(await jsonBody(request));
    const result = await receiveReturn(numericId, { id: user.id, role: user.role }, input);

    if (!result.ok) {
      if (result.reason === "not_found") return apiError(404, "Commande non trouvée.");
      if (result.reason === "forbidden") {
        return apiError(403, "Vous n'êtes pas autorisé à réceptionner ce retour.");
      }
      if (result.reason === "invalid_quantities") {
        return apiError(422, "Les quantités retournées dépassent les quantités commandées.");
      }
      return apiError(409, "Ce retour ne peut pas être réceptionné dans l'état actuel de la commande.");
    }

    return NextResponse.json({ data: result.order });
  } catch (error) {
    return handleApiError(error);
  }
}
