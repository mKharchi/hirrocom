import { NextResponse } from "next/server";
import { deleteOrArchiveUser, requireSuperadmin, updateUser } from "@/lib/auth/service";
import { updateUserSchema } from "@/lib/auth/validation";
import { apiError, handleApiError, jsonBody } from "@/lib/http";

export const runtime = "nodejs";

type RouteParams = {
  params: Promise<{ id: string }>;
};

function parsePositiveId(rawId: string): number | null {
  if (!/^\d+$/.test(rawId)) return null;
  const numericId = Number(rawId);
  return Number.isSafeInteger(numericId) && numericId > 0 ? numericId : null;
}

export async function PATCH(request: Request, { params }: RouteParams) {
  try {
    const superadmin = await requireSuperadmin();
    const { id } = await params;
    const numericId = parsePositiveId(id);

    if (!numericId) {
      return apiError(400, "Identifiant utilisateur invalide.");
    }

    const input = updateUserSchema.parse(await jsonBody(request));
    const result = await updateUser(numericId, input, superadmin.id);

    if (!result.ok) {
      switch (result.reason) {
        case "not_found":
          return apiError(404, "Utilisateur non trouvé.");
        case "conflict":
          return apiError(409, "Ce nom d'utilisateur est déjà utilisé.");
        case "self_action":
          return apiError(409, "Vous ne pouvez pas modifier votre propre rôle.");
        case "last_superadmin":
          return apiError(409, "Impossible de rétrograder le dernier superadmin actif.");
      }
    }

    return NextResponse.json({ data: result.user });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(_request: Request, { params }: RouteParams) {
  try {
    const superadmin = await requireSuperadmin();
    const { id } = await params;
    const numericId = parsePositiveId(id);

    if (!numericId) {
      return apiError(400, "Identifiant utilisateur invalide.");
    }

    const result = await deleteOrArchiveUser(numericId, superadmin.id);

    if (!result.ok) {
      switch (result.reason) {
        case "not_found":
          return apiError(404, "Utilisateur non trouvé.");
        case "self_action":
          return apiError(409, "Vous ne pouvez pas supprimer votre propre compte.");
        case "last_superadmin":
          return apiError(409, "Impossible de supprimer le dernier superadmin actif.");
      }
    }

    return NextResponse.json({ data: { id: result.id, mode: result.mode } });
  } catch (error) {
    return handleApiError(error);
  }
}
