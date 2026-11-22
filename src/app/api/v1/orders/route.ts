import { NextResponse } from "next/server";
import { requireCurrentUser } from "@/lib/auth/service";
import { AuthorizationError } from "@/lib/auth/types";
import { createOrder, listOrders } from "@/lib/orders/service";
import { createOrderSchema, parseOrderFilters } from "@/lib/orders/validation";
import { apiError, handleApiError, jsonBody } from "@/lib/http";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const user = await requireCurrentUser();
    const url = new URL(request.url);
    const filters = parseOrderFilters(url.searchParams);

    // Commercials only ever see their own orders; admins may scope by any
    // commercial using either `commercial` or `commercialId`.
    const commercialId =
      user.role === "ADMIN"
        ? filters.commercialId ?? filters.commercial
        : user.id;

    const result = await listOrders({
      commercialId,
      preparedById: user.role === "ADMIN" ? filters.preparedById : undefined,
      status: filters.status,
      search: filters.search,
      wilaya: filters.wilaya,
      from: filters.from,
      to: filters.to,
      limit: filters.limit,
      cursor: filters.cursor,
    });

    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireCurrentUser();
    if (user.role !== "COMMERCIAL") {
      throw new AuthorizationError("Seuls les commerciaux peuvent créer une commande.");
    }

    const input = createOrderSchema.parse(await jsonBody(request));
    const result = await createOrder(input, user.id);

    if (!result.ok) {
      return apiError(409, "Un ou plusieurs produits ne sont plus disponibles.", {
        productIds: result.productIds,
      });
    }

    return NextResponse.json({ data: result.order }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
