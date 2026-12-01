import "server-only";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { db } from "./db";
import { toAppError } from "./errors";

/**
 * Run a service call from a Server Component. Permission and not-found
 * errors become the matching pages instead of a generic crash.
 */
export async function load<T>(promise: Promise<T>): Promise<T> {
  let failure: ReturnType<typeof toAppError> | null = null;
  try {
    return await promise;
  } catch (err) {
    failure = toAppError(err);
  }
  if (failure.code === "NOT_FOUND") notFound();
  if (failure.code === "FORBIDDEN") redirect("/forbidden");
  if (failure.code === "UNAUTHENTICATED") redirect("/login");
  throw failure;
}

export const getTimezone = cache(async (teamId: string) => {
  const s = await db.teamSettings.findUnique({ where: { teamId }, select: { timezone: true } });
  return s?.timezone ?? "Asia/Kolkata";
});
