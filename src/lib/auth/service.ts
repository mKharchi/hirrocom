import { createHash, randomBytes } from "node:crypto";
import { or } from "@prisma/orm-postgres/orm-client";
import { cookies } from "next/headers";
import { db } from "@/prisma/db";
import { SESSION_COOKIE_NAME, SESSION_MAX_AGE_SECONDS } from "./session-cookie";
import { AuthenticationError, AuthorizationError, type SafeUser, type UserRole } from "./types";
import { hashPassword, verifyPassword } from "./password";
import type { CreateUserInput } from "./validation";
import { canManageOrders, canManageProducts, canManageUsers, canReadAllOrders } from "./permissions";

function tokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function toSafeUser(user: { id: number; username: string; name: string; role: UserRole }): SafeUser {
  return { id: user.id, username: user.username, name: user.name, role: user.role };
}

export async function createSession(userId: number) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000);
  await db.orm.public.Session.create({ tokenHash: tokenHash(token), userId, expiresAt });
  return token;
}

export async function deleteSession(token: string) {
  const session = await db.orm.public.Session.first({ tokenHash: tokenHash(token) });
  if (session) await db.orm.public.Session.where({ id: session.id }).delete();
}

export async function getUserFromSessionToken(token: string | undefined): Promise<SafeUser | null> {
  if (!token) return null;

  const session = await db.orm.public.Session.first({ tokenHash: tokenHash(token) });
  if (!session) return null;
  if (session.expiresAt <= new Date()) {
    await db.orm.public.Session.where({ id: session.id }).delete();
    return null;
  }

  await db.orm.public.Session.where({ id: session.id }).update({ lastUsedAt: new Date() });
  const user = await db.orm.public.User.first({ id: session.userId });
  return user ? toSafeUser(user) : null;
}

export async function getCurrentUser() {
  const cookieStore = await cookies();
  return getUserFromSessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value);
}

export async function requireCurrentUser() {
  const user = await getCurrentUser();
  if (!user) throw new AuthenticationError();
  return user;
}

export async function requireSuperadmin() {
  const user = await requireCurrentUser();
  if (!canManageUsers(user)) throw new AuthorizationError();
  return user;
}

export async function requireProductManager() {
  const user = await requireCurrentUser();
  if (!canManageProducts(user)) throw new AuthorizationError();
  return user;
}

export async function requireOrderManager() {
  const user = await requireCurrentUser();
  if (!canManageOrders(user)) throw new AuthorizationError();
  return user;
}

export async function requireAllOrdersReader() {
  const user = await requireCurrentUser();
  if (!canReadAllOrders(user)) throw new AuthorizationError();
  return user;
}

// Compatibility alias for legacy call sites. New code must use a capability-specific guard.
export const requireAdmin = requireSuperadmin;

export async function authenticate(username: string, password: string) {
  const user = await db.orm.public.User.first({ username });
  if (!user || !(await verifyPassword(user.passwordHash, password))) return null;
  return toSafeUser(user);
}

export async function createUser(input: CreateUserInput, createdById: number) {
  const duplicate = await db.orm.public.User.first({ username: input.username });
  if (duplicate) return null;

  const passwordHash = await hashPassword(input.password);
  const user = await db.orm.public.User.create({
    name: input.name,
    username: input.username,
    passwordHash,
    role: input.role,
    createdById,
  });
  return toSafeUser(user);
}

export async function createCommercial(
  input: Omit<CreateUserInput, "role">,
  createdById: number
) {
  return createUser({ ...input, role: "COMMERCIAL" }, createdById);
}

export async function listUsers(limit: number, cursor?: number) {
  const query = db.orm.public.User.orderBy((user) => user.id.asc());
  const rows = cursor
    ? await query.cursor({ id: cursor }).limit(limit + 1).all()
    : await query.limit(limit + 1).all();
  const hasNextPage = rows.length > limit;
  const users = rows.slice(0, limit).map(toSafeUser);
  return {
    data: users,
    nextCursor: hasNextPage ? users.at(-1)?.id ?? null : null,
  };
}

/**
 * Lists safe user summaries eligible to own an order (`COMMERCIAL` and `SUPERADMIN`).
 */
export async function listOrderOwnerCandidates(): Promise<SafeUser[]> {
  const rows = await db.orm.public.User.where((user) =>
    or(user.role.eq("COMMERCIAL"), user.role.eq("SUPERADMIN"))
  )
    .orderBy((user) => user.name.asc())
    .all();
  return rows.map(toSafeUser);
}

export function parsePagination(searchParams: URLSearchParams) {
  const requestedLimit = Number(searchParams.get("limit") ?? "25");
  const requestedCursor = searchParams.get("cursor");
  const limit = Number.isInteger(requestedLimit) && requestedLimit > 0 ? Math.min(requestedLimit, 100) : 25;
  const cursor = requestedCursor && /^\d+$/.test(requestedCursor) ? Number(requestedCursor) : undefined;
  return { limit, cursor };
}
