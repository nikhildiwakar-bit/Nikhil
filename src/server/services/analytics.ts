import "server-only";
import { db } from "@/server/db";
import { type Actor, assertCan } from "@/server/auth/actor";
import { can } from "@/server/auth/permissions";
import { playerScope } from "./players";

const WEEK = 7 * 24 * 60 * 60 * 1000;

/** Margin of each recent completed match, oldest first. */
export async function resultsTrend(actor: Actor, take = 12) {
  assertCan(actor, "matches:read");
  const matches = await db.match.findMany({
    where: {
      teamId: actor.teamId,
      status: "COMPLETED",
      ourScore: { not: null },
      theirScore: { not: null },
    },
    orderBy: { startsAt: "desc" },
    take,
    select: {
      id: true,
      opponentName: true,
      startsAt: true,
      ourScore: true,
      theirScore: true,
      round: true,
    },
  });
  return matches.reverse().map((m) => ({ ...m, margin: m.ourScore! - m.theirScore! }));
}

/**
 * Weekly training attendance rate for the last `weeks` weeks (Monday-start, UTC),
 * scoped like the attendance report. Weeks without marked attendance are null.
 */
export async function attendanceTrend(actor: Actor, weeks = 12) {
  const scope = can(actor.role, "attendance:read:all")
    ? playerScope(actor)
    : { id: actor.playerId ?? "__none__" };
  const now = new Date();
  const monday = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate() - ((now.getUTCDay() + 6) % 7),
    ),
  );
  const start = new Date(monday.getTime() - (weeks - 1) * WEEK);
  const rows = await db.attendance.findMany({
    where: {
      player: scope,
      training: { teamId: actor.teamId, cancelled: false, startsAt: { gte: start, lte: now } },
    },
    select: { status: true, training: { select: { startsAt: true } } },
  });
  const buckets = Array.from({ length: weeks }, (_, i) => ({
    week: new Date(start.getTime() + i * WEEK),
    attended: 0,
    marked: 0,
  }));
  for (const r of rows) {
    const i = Math.floor((r.training.startsAt.getTime() - start.getTime()) / WEEK);
    const b = buckets[i];
    if (!b) continue;
    b.marked++;
    if (r.status === "PRESENT" || r.status === "LATE") b.attended++;
  }
  return buckets.map((b) => ({
    ...b,
    rate: b.marked ? Math.round((b.attended / b.marked) * 100) : null,
  }));
}
