import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { Actor } from "./actor";
import { SESSION_COOKIE, validateSessionToken } from "./session";
import { unauthenticated } from "@/server/errors";

/** Resolve the signed-in user for this request (memoised per request). */
export const getCurrentActor = cache(async (): Promise<Actor | null> => {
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
