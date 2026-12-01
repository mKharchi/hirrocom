import { NextResponse } from "next/server";
import { requireCurrentUser } from "@/lib/auth/service";
import { exchangeOrder } from "@/lib/orders/service";
import { exchangeOrderSchema } from "@/lib/orders/validation";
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

    const input = exchangeOrderSchema.parse(await jsonBody(request));
    const result = await exchangeOrder(numericId, { id: user.id, role: user.role }, input);
    if (!result.ok) {
      if (result.reason === "not_found") return apiError(404, "Commande non trouvée.");
      if (result.reason === "forbidden") return apiError(403, "Vous n'êtes pas autorisé à échanger cette commande.");
      if (result.reason === "unavailable_products") {
        return apiError(409, "Un produit de remplacement est indisponible.", {
          productIds: result.productIds,
        });
      }
      return apiError(409, "Cette commande ne peut pas être échangée dans son état actuel.");
    }

    return NextResponse.json({ data: result.order });
  } catch (error) {
    return handleApiError(error);
  }
}
