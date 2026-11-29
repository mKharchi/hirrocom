import { createHash, randomBytes } from "node:crypto";
import { and, or } from "@prisma/orm-postgres/orm-client";
import { cookies } from "next/headers";
import { db } from "@/prisma/db";
import { SESSION_COOKIE_NAME, SESSION_MAX_AGE_SECONDS } from "./session-cookie";
import {
  AuthenticationError,
  AuthorizationError,
  type DeleteUserResult,
  type ManagedUser,
  type SafeUser,
  type UpdateUserResult,
  type UserRole,
} from "./types";
import { hashPassword, verifyPassword } from "./password";
import { updateUserSchema, type CreateUserInput, type UpdateUserInput } from "./validation";
import { canManageOrders, canManageProducts, canManageUsers, canReadAllOrders } from "./permissions";

function tokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function toSafeUser(user: {
  id: number;
  username: string;
  archivedUsername?: string | null;
  name: string;
  role: UserRole;
}): SafeUser {
  return { id: user.id, username: user.archivedUsername ?? user.username, name: user.name, role: user.role };
}

function toManagedUser(user: {
  id: number;
  username: string;
  archivedUsername?: string | null;
  name: string;
  role: UserRole;
  isActive: boolean;
  archivedAt: Date | null;
  createdAt: Date;
}): ManagedUser {
  return {
    id: user.id,
    username: user.archivedUsername ?? user.username,
    name: user.name,
    role: user.role,
    isActive: user.isActive,
    archivedAt: user.archivedAt,
    createdAt: user.createdAt,
  };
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

  const user = await db.orm.public.User.first({ id: session.userId });
  if (!user || !user.isActive) {
    await db.orm.public.Session.where({ id: session.id }).delete();
    return null;
  }

  await db.orm.public.Session.where({ id: session.id }).update({ lastUsedAt: new Date() });
  return toSafeUser(user);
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

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function countActiveSuperadmins(tx: DbTransaction): Promise<number> {
  const { total } = await tx.orm.public.User
    .where((u) => and(u.role.eq("SUPERADMIN"), u.isActive.eq(true)))
    .aggregate((a) => ({ total: a.count() }));
  return total;
}

export async function authenticate(username: string, password: string) {
  const user = await db.orm.public.User.first({ username });
  if (!user || !user.isActive || !(await verifyPassword(user.passwordHash, password))) return null;
  return toSafeUser(user);
}

export async function createUser(
  input: CreateUserInput,
  createdById: number
): Promise<ManagedUser | null> {
  const duplicate = await db.orm.public.User.first({ username: input.username });
  if (duplicate) return null;
  const reservedArchive = await db.orm.public.User.first({ archivedUsername: input.username });
  if (reservedArchive) return null;

  const passwordHash = await hashPassword(input.password);
  const user = await db.orm.public.User.create({
    name: input.name,
    username: input.username,
    passwordHash,
    role: input.role,
    createdById,
  });
  return toManagedUser(user);
}

export async function createCommercial(
  input: Omit<CreateUserInput, "role">,
  createdById: number
) {
  return createUser({ ...input, role: "COMMERCIAL" }, createdById);
}

export async function listUsers(
  limit: number,
  cursor?: number,
  options?: { includeArchived?: boolean }
): Promise<{ data: ManagedUser[]; nextCursor: number | null }> {
  let query = db.orm.public.User.orderBy((user) => user.id.asc());
  if (!options?.includeArchived) {
    query = query.where((user) => user.isActive.eq(true));
  }
  const rows = cursor
    ? await query.cursor({ id: cursor }).limit(limit + 1).all()
    : await query.limit(limit + 1).all();
  const hasNextPage = rows.length > limit;
  const users = rows.slice(0, limit).map(toManagedUser);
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
    and(
      user.isActive.eq(true),
      or(user.role.eq("COMMERCIAL"), user.role.eq("SUPERADMIN"))
    )
  )
    .orderBy((user) => user.name.asc())
    .all();
  return rows.map(toSafeUser);
}

export async function updateUser(
  targetId: number,
  input: UpdateUserInput,
  actorId: number
): Promise<UpdateUserResult> {
  const parsed = updateUserSchema.parse(input);
  const passwordHash = parsed.password ? await hashPassword(parsed.password) : undefined;

  return db.transaction(async (tx) => {
    const existing = await tx.orm.public.User.first({ id: targetId });
    if (!existing || !existing.isActive) {
      return { ok: false, reason: "not_found" };
    }

    if (targetId === actorId && parsed.role !== undefined && parsed.role !== "SUPERADMIN") {
      return { ok: false, reason: "self_action" };
    }

    if (
      existing.role === "SUPERADMIN" &&
      parsed.role !== undefined &&
      parsed.role !== "SUPERADMIN"
    ) {
      const activeSuperadmins = await countActiveSuperadmins(tx);
      if (activeSuperadmins <= 1) {
        return { ok: false, reason: "last_superadmin" };
      }
    }

    if (parsed.username !== undefined && parsed.username !== existing.username) {
      const duplicate = await tx.orm.public.User.first({ username: parsed.username });
      if (duplicate && duplicate.id !== targetId) {
        return { ok: false, reason: "conflict" };
      }
    }

    const updates: Partial<{
      name: string;
      username: string;
      role: UserRole;
      passwordHash: string;
    }> = {};
    if (parsed.name !== undefined) updates.name = parsed.name;
    if (parsed.username !== undefined) updates.username = parsed.username;
    if (parsed.role !== undefined) updates.role = parsed.role;
    if (passwordHash !== undefined) updates.passwordHash = passwordHash;

    await tx.orm.public.User.where({ id: targetId }).update(updates);

    const roleChanged = parsed.role !== undefined && parsed.role !== existing.role;
    if (roleChanged || passwordHash !== undefined) {
      await tx.orm.public.Session.where({ userId: targetId }).deleteAll();
    }

    const updated = await tx.orm.public.User.first({ id: targetId });
    return updated ? { ok: true, user: toManagedUser(updated) } : { ok: false, reason: "not_found" };
  });
}

export async function deleteOrArchiveUser(
  targetId: number,
  actorId: number
): Promise<DeleteUserResult> {
  if (targetId === actorId) {
    return { ok: false, reason: "self_action" };
  }

  return db.transaction(async (tx) => {
    const existing = await tx.orm.public.User.first({ id: targetId });
    if (!existing || !existing.isActive) {
      return { ok: false, reason: "not_found" };
    }

    if (existing.role === "SUPERADMIN") {
      const activeSuperadmins = await countActiveSuperadmins(tx);
      if (activeSuperadmins <= 1) {
        return { ok: false, reason: "last_superadmin" };
      }
    }

    await tx.orm.public.Session.where({ userId: targetId }).deleteAll();

    const commercialOrders = await tx.orm.public.Order.where({
      commercialId: targetId,
    }).aggregate((a) => ({ total: a.count() }));
    const preparedOrders = await tx.orm.public.Order.where({
      preparedById: targetId,
    }).aggregate((a) => ({ total: a.count() }));
    const statusActions = await tx.orm.public.OrderStatusHistory.where({
      actorId: targetId,
    }).aggregate((a) => ({ total: a.count() }));

    if (commercialOrders.total + preparedOrders.total + statusActions.total > 0) {
      await tx.orm.public.User.where({ id: targetId }).update({
        isActive: false,
        archivedAt: new Date(),
        archivedUsername: existing.username,
        username: `archived-${targetId}-${randomBytes(8).toString("hex")}`,
      });
      return { ok: true, mode: "archived", id: targetId };
    }

    await tx.orm.public.Product.where({ createdById: targetId }).updateAll({ createdById: null });
    await tx.orm.public.User.where({ createdById: targetId }).updateAll({ createdById: null });
    await tx.orm.public.User.where({ id: targetId }).delete();
    return { ok: true, mode: "deleted", id: targetId };
  });
}

export function parsePagination(searchParams: URLSearchParams) {
  const requestedLimit = Number(searchParams.get("limit") ?? "25");
  const requestedCursor = searchParams.get("cursor");
  const limit = Number.isInteger(requestedLimit) && requestedLimit > 0 ? Math.min(requestedLimit, 100) : 25;
  const cursor = requestedCursor && /^\d+$/.test(requestedCursor) ? Number(requestedCursor) : undefined;
  return { limit, cursor };
}
