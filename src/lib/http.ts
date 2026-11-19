import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AuthenticationError, AuthorizationError } from "./auth/types";

export function apiError(status: number, message: string, details?: unknown) {
  return NextResponse.json({ error: { message, details } }, { status });
}

export function handleApiError(error: unknown) {
  if (error instanceof AuthenticationError) return apiError(401, error.message);
  if (error instanceof AuthorizationError) return apiError(403, error.message);
  if (error instanceof ZodError) return apiError(422, "Données invalides", error.flatten());
  console.error(error);
  return apiError(500, "Une erreur interne est survenue.");
}

export async function jsonBody(request: Request) {
  try {
    return await request.json();
  } catch {
    throw new ZodError([]);
  }
}
