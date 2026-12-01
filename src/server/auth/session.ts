import "server-only";
import { cookies } from "next/headers";
import { db } from "@/server/db";
import { generateToken, sha256 } from "./crypto";

const DAY = 24 * 60 * 60 * 1000;
export const SESSION_TTL_MS = 30 * DAY;
const REFRESH_WHEN_LEFT_MS = 15 * DAY;

/** `__Host-` prefix forces Secure + Path=/ + no Domain in production. */
export const SESSION_COOKIE =
  process.env.NODE_ENV === "production" ? "__Host-jumbish_session" : "jumbish_session";

export async function createSession(
  userId: string,
  meta: { userAgent?: string | null; ip?: string | null } = {},
) {
  const token = generateToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.session.create({
    data: {
      id: sha256(token),
      userId,
      expiresAt,
      userAgent: meta.userAgent?.slice(0, 512),
      ip: meta.ip?.slice(0, 64),
    },
  });
  return { token, expiresAt };
}

/** Returns the session + user, extending it (sliding expiry) when past half-life. */
export async function validateSessionToken(token: string) {
  const id = sha256(token);
  const session = await db.session.findUnique({
    where: { id },
    include: {
      user: { include: { player: { select: { id: true } }, coach: { select: { id: true } } } },
    },
  });
  if (!session) return null;
  if (session.expiresAt.getTime() <= Date.now() || !session.user.isActive) {
    await db.session.delete({ where: { id } }).catch(() => {});
    return null;
  }
  let refreshed = false;
  if (session.expiresAt.getTime() - Date.now() < REFRESH_WHEN_LEFT_MS) {
    session.expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    await db.session.update({ where: { id }, data: { expiresAt: session.expiresAt } });
    refreshed = true;
  }
  return { session, user: session.user, refreshed };
}

export async function invalidateSession(token: string) {
  await db.session.deleteMany({ where: { id: sha256(token) } });
}

export async function invalidateAllUserSessions(userId: string) {
  await db.session.deleteMany({ where: { userId } });
}

export async function setSessionCookie(token: string, expiresAt: Date) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function clearSessionCookie() {
  (await cookies()).set(SESSION_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}
