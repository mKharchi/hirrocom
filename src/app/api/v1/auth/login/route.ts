import { NextResponse } from "next/server";
import { authenticate, createSession } from "@/lib/auth/service";
import { setSessionCookie } from "@/lib/auth/session-cookie";
import { clearFailedLogins, getClientIp, getLoginLock, recordFailedLogin } from "@/lib/auth/throttle";
import { loginSchema } from "@/lib/auth/validation";
import { apiError, handleApiError, jsonBody } from "@/lib/http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const input = loginSchema.parse(await jsonBody(request));
    const ip = getClientIp(request);
    const lockedUntil = await getLoginLock(input.username, ip);
    if (lockedUntil) {
      const retryAfter = Math.max(1, Math.ceil((lockedUntil.getTime() - Date.now()) / 1000));
      const response = apiError(429, "Trop de tentatives. Réessayez plus tard.", { retryAfter });
      response.headers.set("Retry-After", String(retryAfter));
      return response;
    }

    const user = await authenticate(input.username, input.password);
    if (!user) {
      const newLock = await recordFailedLogin(input.username, ip);
      if (newLock) {
        const retryAfter = Math.max(1, Math.ceil((newLock.getTime() - Date.now()) / 1000));
        const response = apiError(429, "Trop de tentatives. Réessayez plus tard.", { retryAfter });
        response.headers.set("Retry-After", String(retryAfter));
        return response;
      }
      return apiError(401, "Nom d'utilisateur ou mot de passe incorrect.");
    }

    await clearFailedLogins(input.username, ip);
    const token = await createSession(user.id);
    const response = NextResponse.json({ data: user });
    setSessionCookie(response, token);
    return response;
  } catch (error) {
    return handleApiError(error);
  }
}
