import { NextResponse } from "next/server";
import { requireCurrentUser } from "@/lib/auth/service";
import { canReadAllOrders } from "@/lib/auth/permissions";
import { AuthorizationError } from "@/lib/auth/types";
import { getOrderById } from "@/lib/orders/service";
import { apiError, handleApiError } from "@/lib/http";

export const runtime = "nodejs";

type RouteParams = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: Request, { params }: RouteParams) {
  try {
    const user = await requireCurrentUser();
    const { id } = await params;
    const numericId = Number(id);

    if (!Number.isInteger(numericId) || numericId <= 0) {
      return apiError(400, "Identifiant de commande invalide.");
    }

    if (user.role !== "COMMERCIAL" && !canReadAllOrders(user)) {
      throw new AuthorizationError("Ce rôle ne peut pas consulter les commandes.");
    }

    const order = await getOrderById(numericId);
    // A commercial must not learn that another commercial's order exists.
    if (!order || (user.role === "COMMERCIAL" && order.commercialId !== user.id)) {
      return apiError(404, "Commande non trouvée.");
    }

    return NextResponse.json({ data: order });
  } catch (error) {
    return handleApiError(error);
  }
}
