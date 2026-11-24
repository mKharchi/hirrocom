import { NextResponse } from "next/server";
import { requireCurrentUser, requireProductManager } from "@/lib/auth/service";
import { getProductById, updateProduct } from "@/lib/products/service";
import { updateProductSchema } from "@/lib/products/validation";
import { apiError, handleApiError, jsonBody } from "@/lib/http";

export const runtime = "nodejs";

type RouteParams = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: Request, { params }: RouteParams) {
  try {
    await requireCurrentUser();
    const { id } = await params;
    const numericId = Number(id);

    if (!Number.isInteger(numericId) || numericId <= 0) {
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
    const numericId = Number(id);

    if (!Number.isInteger(numericId) || numericId <= 0) {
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
