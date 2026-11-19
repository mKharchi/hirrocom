import type { NextResponse } from "next/server";

export const SESSION_COOKIE_NAME = "hirrocom_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24;

const baseCookie = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
};

export function setSessionCookie(response: NextResponse, token: string) {
  response.cookies.set({
    ...baseCookie,
    name: SESSION_COOKIE_NAME,
    value: token,
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export function clearSessionCookie(response: NextResponse) {
  response.cookies.set({ ...baseCookie, name: SESSION_COOKIE_NAME, value: "", maxAge: 0 });
}
