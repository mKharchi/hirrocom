import { NextResponse } from "next/server";
import { createCommercial, listUsers, parsePagination, requireAdmin } from "@/lib/auth/service";
import { createCommercialSchema } from "@/lib/auth/validation";
import { apiError, handleApiError, jsonBody } from "@/lib/http";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    await requireAdmin();
    const { limit, cursor } = parsePagination(new URL(request.url).searchParams);
    return NextResponse.json(await listUsers(limit, cursor));
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin();
    const input = createCommercialSchema.parse(await jsonBody(request));
    const user = await createCommercial(input, admin.id);
    if (!user) return apiError(409, "Ce nom d'utilisateur est déjà utilisé.");
    return NextResponse.json({ data: user }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
