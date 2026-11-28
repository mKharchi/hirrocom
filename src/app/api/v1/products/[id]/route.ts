import { NextResponse } from "next/server";
import { requireCurrentUser, requireProductManager } from "@/lib/auth/service";
import { deleteOrArchiveProduct, getProductById, updateProduct } from "@/lib/products/service";
import { updateProductSchema } from "@/lib/products/validation";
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

export async function GET(_request: Request, { params }: RouteParams) {
  try {
    await requireCurrentUser();
    const { id } = await params;
    const numericId = parsePositiveId(id);

    if (!numericId) {
      return apiError(400, "Identifiant de produit invalide.");
    }

    const product = await getProductById(numericId);
    if (!product) {
      return apiError(404, "Produit non trouvé.");
    }

    return NextResponse.json({ data: product });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request, { params }: RouteParams) {
  try {
    await requireProductManager();
    const { id } = await params;
    const numericId = parsePositiveId(id);

    if (!numericId) {
      return apiError(400, "Identifiant de produit invalide.");
    }

    const input = updateProductSchema.parse(await jsonBody(request));
    const product = await updateProduct(numericId, input);

    if (!product) {
      return apiError(404, "Produit non trouvé.");
    }

    return NextResponse.json({ data: product });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(_request: Request, { params }: RouteParams) {
  try {
    await requireProductManager();
    const { id } = await params;
    const numericId = parsePositiveId(id);

    if (!numericId) {
      return apiError(400, "Identifiant de produit invalide.");
    }

    const result = await deleteOrArchiveProduct(numericId);
    if (!result.ok) {
      return apiError(404, "Produit non trouvé.");
    }

    return NextResponse.json({ data: { id: result.id, mode: result.mode } });
  } catch (error) {
    return handleApiError(error);
  }
}
