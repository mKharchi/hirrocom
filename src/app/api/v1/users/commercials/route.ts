import { NextResponse } from "next/server";
import { and } from "@prisma/orm-postgres/orm-client";
import { requireCurrentUser } from "@/lib/auth/service";
import { canLookupCommercials } from "@/lib/auth/permissions";
import { AuthorizationError } from "@/lib/auth/types";
import { db } from "@/prisma/db";
import { handleApiError } from "@/lib/http";

export const runtime = "nodejs";

/**
 * Narrow commercial lookup for order-creation forms.
 * Returns only { id, name, username } for active COMMERCIAL accounts.
 * Allowed roles: SUPERADMIN and ORDER_MANAGER only.
 */
export async function GET() {
  try {
    const user = await requireCurrentUser();
    if (!canLookupCommercials(user)) {
      throw new AuthorizationError("Accès réservé aux créateurs de commandes.");
    }

    const commercials = await db.orm.public.User.where((u) =>
      and(u.role.eq("COMMERCIAL"), u.isActive.eq(true))
    )
      .orderBy((u) => u.name.asc())
      .select("id", "name", "username")
      .all();

    return NextResponse.json({ data: commercials });
  } catch (error) {
    return handleApiError(error);
  }
}
