import { NextResponse } from "next/server";
import { requireCurrentUser, requireProductManager } from "@/lib/auth/service";
import { createProduct, listProducts } from "@/lib/products/service";
import { createProductSchema } from "@/lib/products/validation";
import { apiError, handleApiError, jsonBody } from "@/lib/http";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const user = await requireCurrentUser();

    const url = new URL(request.url);
    const search = url.searchParams.get("search") || undefined;
    const availableParam = url.searchParams.get("available");
    const requestedAvailableOnly =
      availableParam === "true"
        ? true
        : availableParam === "false"
        ? false
        : undefined;
    const availableOnly = user.role === "COMMERCIAL" ? true : requestedAvailableOnly;

    const limitParam = Number(url.searchParams.get("limit") || "25");
    const limit = Number.isInteger(limitParam) && limitParam > 0 ? limitParam : 25;
    const cursorParam = url.searchParams.get("cursor");
    const cursor =
      cursorParam && /^\d+$/.test(cursorParam) ? Number(cursorParam) : undefined;

    const result = await listProducts({
      search,
      availableOnly,
      limit,
      cursor,
    });

    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const productManager = await requireProductManager();
    const input = createProductSchema.parse(await jsonBody(request));
    const product = await createProduct(input, productManager.id);

    if (!product) {
      return apiError(409, "Un produit actif avec cette référence existe déjà.");
    }

    return NextResponse.json({ data: product }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
