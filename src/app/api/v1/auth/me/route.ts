import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/service";
import { apiError, handleApiError } from "@/lib/http";

export const runtime = "nodejs";

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return apiError(401, "Authentification requise");
    return NextResponse.json({ data: user });
  } catch (error) {
    return handleApiError(error);
  }
}
