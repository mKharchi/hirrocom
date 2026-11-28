import { NextResponse } from "next/server";
import { createUser, listUsers, parsePagination, requireSuperadmin } from "@/lib/auth/service";
import { createUserSchema } from "@/lib/auth/validation";
import { apiError, handleApiError, jsonBody } from "@/lib/http";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    await requireSuperadmin();
    const { searchParams } = new URL(request.url);
    const { limit, cursor } = parsePagination(searchParams);
    const includeArchived = searchParams.get("includeArchived") === "true";
    return NextResponse.json(await listUsers(limit, cursor, { includeArchived }));
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const superadmin = await requireSuperadmin();
    const input = createUserSchema.parse(await jsonBody(request));
    const user = await createUser(input, superadmin.id);
    if (!user) return apiError(409, "Ce nom d'utilisateur est déjà utilisé.");
    return NextResponse.json({ data: user }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
