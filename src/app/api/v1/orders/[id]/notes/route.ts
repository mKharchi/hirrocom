import { NextResponse } from "next/server";
import { requireCurrentUser } from "@/lib/auth/service";
import { AuthorizationError } from "@/lib/auth/types";
import { editNotes } from "@/lib/orders/service";
import { editOrderNotesSchema } from "@/lib/orders/validation";
import { apiError, handleApiError, jsonBody } from "@/lib/http";

export const runtime = "nodejs";

type RouteParams = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: RouteParams) {
  try {
    const user = await requireCurrentUser();
    if (user.role !== "SUPERADMIN" && user.role !== "ORDER_MANAGER") {
      throw new AuthorizationError("Seul un gestionnaire de commandes peut modifier les remarques.");
    }
    const numericId = Number((await params).id);
    if (!Number.isInteger(numericId) || numericId <= 0) return apiError(400, "Identifiant de commande invalide.");
    const body = editOrderNotesSchema.parse(await jsonBody(request));
    const result = await editNotes(numericId, { id: user.id, role: user.role }, body.notes);
    if (!result.ok) {
      if (result.reason === "not_found") return apiError(404, "Commande non trouvée.");
      if (result.reason === "forbidden") return apiError(403, "Accès refusé.");
      return apiError(409, "Les remarques ne peuvent pas être modifiées après annulation.");
    }
    return NextResponse.json({ data: result.order });
  } catch (error) { return handleApiError(error); }
}
