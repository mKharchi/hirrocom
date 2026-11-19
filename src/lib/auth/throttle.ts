import { createHash } from "node:crypto";
import { db } from "@/prisma/db";

const MAX_FAILED_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;

function keyFor(username: string, ip: string) {
  return createHash("sha256").update(`${username}\u0000${ip}`).digest("hex");
}

export function getClientIp(request: Request) {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

export async function getLoginLock(username: string, ip: string) {
  const record = await db.orm.public.AuthThrottle.first({ key: keyFor(username, ip) });
  if (!record?.lockedUntil || record.lockedUntil <= new Date()) return null;
  return record.lockedUntil;
}

export async function recordFailedLogin(username: string, ip: string) {
  const key = keyFor(username, ip);
  const now = new Date();
  const existing = await db.orm.public.AuthThrottle.first({ key });

  if (!existing || now.getTime() - existing.windowStartedAt.getTime() >= WINDOW_MS) {
    await db.orm.public.AuthThrottle.upsert({
      create: { key, failedAttempts: 1, windowStartedAt: now, lockedUntil: null },
      update: { failedAttempts: 1, windowStartedAt: now, lockedUntil: null },
    });
    return null;
  }

  const failedAttempts = existing.failedAttempts + 1;
  const lockedUntil = failedAttempts >= MAX_FAILED_ATTEMPTS ? new Date(now.getTime() + WINDOW_MS) : null;
  await db.orm.public.AuthThrottle.where({ key }).update({ failedAttempts, lockedUntil });
  return lockedUntil;
}

export async function clearFailedLogins(username: string, ip: string) {
  await db.orm.public.AuthThrottle.where({ key: keyFor(username, ip) }).delete();
}
