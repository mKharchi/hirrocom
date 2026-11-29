import { NextResponse } from "next/server";
import { requireCurrentUser } from "@/lib/auth/service";
import { AuthorizationError } from "@/lib/auth/types";
import { canCreateOrder, canReadAllOrders } from "@/lib/auth/permissions";
import {
  createOrder,
  listOrders,
  resolveOrderCommercialId,
} from "@/lib/orders/service";
import { createOrderSchema, parseOrderFilters } from "@/lib/orders/validation";
import { apiError, handleApiError, jsonBody } from "@/lib/http";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const user = await requireCurrentUser();
    const url = new URL(request.url);
    const filters = parseOrderFilters(url.searchParams);

    // Commercials only ever see orders they created. Superadmins, order managers,
    // and stock managers may read the full order board and apply its filters.
    if (user.role !== "COMMERCIAL" && !canReadAllOrders(user)) {
      throw new AuthorizationError("Ce rôle ne peut pas consulter les commandes.");
    }

    const commercialId = canReadAllOrders(user)
      ? filters.commercialId ?? filters.commercial
      : user.id;

    const result = await listOrders({
      commercialId,
      preparedById: canReadAllOrders(user) ? filters.preparedById : undefined,
      status: filters.status,
      search: filters.search,
      wilaya: filters.wilaya,
      from: filters.from,
      to: filters.to,
      limit: filters.limit,
      cursor: filters.cursor,
      bucket: filters.bucket,
    });

    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireCurrentUser();
    if (!canCreateOrder(user)) {
      throw new AuthorizationError("Ce rôle ne peut pas créer de commande.");
    }

    const input = createOrderSchema.parse(await jsonBody(request));
    if (user.role === "COMMERCIAL" && input.bonNumber) {
      return apiError(422, "Les commerciaux ne peuvent pas renseigner un numéro de bon.");
    }
    const ownership = await resolveOrderCommercialId(user, input.commercialId);
    if (!ownership.ok) {
      return apiError(422, ownership.message);
    }

    const result = await createOrder(input, ownership.commercialId, {
      confirmDirectly:
        (user.role === "SUPERADMIN" || user.role === "ORDER_MANAGER") &&
        Boolean(input.bonNumber),
    });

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
