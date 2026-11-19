import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { deleteSession } from "@/lib/auth/service";
import { clearSessionCookie, SESSION_COOKIE_NAME } from "@/lib/auth/session-cookie";

export const runtime = "nodejs";

export async function POST() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (token) await deleteSession(token);
  const response = new NextResponse(null, { status: 204 });
  clearSessionCookie(response);
  return response;
}
