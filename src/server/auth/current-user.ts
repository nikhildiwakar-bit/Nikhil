import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { Actor } from "./actor";
import { SESSION_COOKIE, validateSessionToken } from "./session";
import { unauthenticated } from "@/server/errors";
import { db } from "@/server/db";
import { isOpenAccess } from "./mode";

/**
 * Open-access mode: everyone acts as the team's first active Super Admin
 * (created on first use if missing), so audit logs still have an author.
 */
async function openAccessActor(): Promise<Actor> {
  const team =
    (await db.team.findFirst({ orderBy: { createdAt: "asc" } })) ??
    (await db.team.create({ data: { name: "JUMBISH", settings: { create: {} } } }));
  const user =
    (await db.user.findFirst({
      where: { teamId: team.id, role: "SUPER_ADMIN", isActive: true },
      orderBy: { createdAt: "asc" },
    })) ??
    (await db.user.create({
      data: {
        teamId: team.id,
        email: "team@jumbish.local",
        name: "JUMBISH Team",
        role: "SUPER_ADMIN",
      },
    }));
  return {
    id: user.id,
    role: "SUPER_ADMIN",
    teamId: team.id,
    name: "JUMBISH Team",
    email: "",
    playerId: null,
    coachId: null,
  };
}

/** Resolve the signed-in user for this request (memoised per request). */
export const getCurrentActor = cache(async (): Promise<Actor | null> => {
  if (isOpenAccess()) return openAccessActor();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const result = await validateSessionToken(token);
  if (!result) return null;
  const { user } = result;
  return {
    id: user.id,
    role: user.role,
    teamId: user.teamId,
    name: user.name,
    email: user.email,
    playerId: user.player?.id ?? null,
    coachId: user.coach?.id ?? null,
  };
});

/** For pages: redirect to /login when not signed in. */
export async function requirePageActor(): Promise<Actor> {
  const actor = await getCurrentActor();
  if (!actor) redirect("/login");
  return actor;
}

/** For API routes: throw 401 when not signed in. */
export async function requireApiActor(): Promise<Actor> {
  const actor = await getCurrentActor();
  if (!actor) throw unauthenticated();
  return actor;
}
