import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { AppError } from "@/server/errors";
import { type Actor, assertCan } from "@/server/auth/actor";
import { trackPointSchema, trackStatSchema, type TrackedStat } from "@/lib/validation/resources";
import { getMatch } from "./matches";
import { playerScope } from "./players";

/**
 * Live stat tracking from the sideline. Every action updates the per-match
 * totals atomically (increments, inside a transaction) and is logged as a
 * StatEvent so the last action can be undone exactly.
 */

type PointPayload = { line: string[]; start: "O" | "D"; scoredBy: "us" | "them" };
type StatPayload = { playerId: string; stat: TrackedStat };

async function assertTrackable(actor: Actor, matchId: string, playerIds: string[]) {
  assertCan(actor, "stats:manage");
  const m = await getMatch(actor, matchId);
  if (m.status === "COMPLETED" || m.status === "CANCELLED" || m.status === "POSTPONED") {
    throw new AppError("BAD_REQUEST", "Reopen the match (set it live) to track stats");
  }
  const allowed = await db.player.count({
    where: { AND: [playerScope(actor), { id: { in: playerIds } }] },
  });
  if (allowed !== new Set(playerIds).size)
    throw new AppError("FORBIDDEN", "You can only track your players");
  return m;
}

/** Live view for the tracker: score + every tracked player's line so far. */
export async function trackerState(actor: Actor, matchId: string) {
  const [match, stats, last] = await Promise.all([
    getMatch(actor, matchId),
    db.matchStatistic.findMany({ where: { matchId, player: playerScope(actor) } }),
    db.statEvent.findMany({ where: { matchId }, orderBy: { createdAt: "desc" }, take: 8 }),
  ]);
  return { match, stats, recent: last };
}

/** A point is over: credit the line (O or D) and update the score. */
export async function recordPoint(actor: Actor, matchId: string, input: unknown) {
  const p = trackPointSchema.parse(input);
  const line = [...new Set(p.line)];
  await assertTrackable(actor, matchId, line);
  const field = p.scoredBy === "us" ? "ourScore" : "theirScore";
  const side = p.start === "O" ? "oPoints" : "dPoints";
  await db.$transaction(async (tx) => {
    await tx.match.updateMany({ where: { id: matchId, ourScore: null }, data: { ourScore: 0 } });
    await tx.match.updateMany({
      where: { id: matchId, theirScore: null },
      data: { theirScore: 0 },
    });
    const res = await tx.match.updateMany({
      where: { id: matchId, [field]: { lt: 99 } },
      data: { [field]: { increment: 1 }, status: "LIVE" },
    });
    if (res.count === 0) throw new AppError("BAD_REQUEST", "Score can't go above 99");
    for (const playerId of line) {
      await tx.matchStatistic.upsert({
        where: { matchId_playerId: { matchId, playerId } },
        create: { matchId, playerId, played: true, pointsPlayed: 1, [side]: 1 },
        update: { played: true, pointsPlayed: { increment: 1 }, [side]: { increment: 1 } },
      });
    }
    await tx.statEvent.create({
      data: {
        matchId,
        kind: "POINT",
        payload: { line, start: p.start, scoredBy: p.scoredBy } satisfies PointPayload,
        createdById: actor.id,
      },
    });
  });
  return trackerState(actor, matchId);
}

/** One action by one player (goal, assist, block, huck, sky, catch, drop, turnover). */
export async function recordStat(actor: Actor, matchId: string, input: unknown) {
  const { playerId, stat } = trackStatSchema.parse(input);
  await assertTrackable(actor, matchId, [playerId]);
  await db.$transaction(async (tx) => {
    await tx.match.updateMany({
      where: { id: matchId, status: "SCHEDULED" },
      data: { status: "LIVE", ourScore: 0, theirScore: 0 },
    });
    const r = await tx.matchStatistic.upsert({
      where: { matchId_playerId: { matchId, playerId } },
      create: { matchId, playerId, played: true, [stat]: 1 },
      update: { played: true, [stat]: { increment: 1 } },
    });
    if (r[stat] > 999) throw new AppError("BAD_REQUEST", "That number looks wrong");
    await tx.statEvent.create({
      data: {
        matchId,
        kind: "STAT",
        payload: { playerId, stat } satisfies StatPayload,
        createdById: actor.id,
      },
    });
  });
  return trackerState(actor, matchId);
}

/** Reverse the most recent tracked action for this match. */
export async function undoLast(actor: Actor, matchId: string) {
  assertCan(actor, "stats:manage");
  const m = await getMatch(actor, matchId);
  if (m.status === "COMPLETED") throw new AppError("BAD_REQUEST", "Reopen the match to undo");
  await db.$transaction(async (tx) => {
    const ev = await tx.statEvent.findFirst({ where: { matchId }, orderBy: { createdAt: "desc" } });
    if (!ev) throw new AppError("BAD_REQUEST", "Nothing to undo");
    if (ev.kind === "POINT") {
      const p = ev.payload as PointPayload;
      const field = p.scoredBy === "us" ? "ourScore" : "theirScore";
      const side = p.start === "O" ? "oPoints" : "dPoints";
      await tx.match.updateMany({
        where: { id: matchId, [field]: { gt: 0 } },
        data: { [field]: { decrement: 1 } },
      });
      await tx.matchStatistic.updateMany({
        where: {
          matchId,
          playerId: { in: p.line },
          pointsPlayed: { gt: 0 },
          [side]: { gt: 0 },
        } as Prisma.MatchStatisticWhereInput,
        data: { pointsPlayed: { decrement: 1 }, [side]: { decrement: 1 } },
      });
    } else {
      const p = ev.payload as StatPayload;
      await tx.matchStatistic.updateMany({
        where: {
          matchId,
          playerId: p.playerId,
          [p.stat]: { gt: 0 },
        } as Prisma.MatchStatisticWhereInput,
        data: { [p.stat]: { decrement: 1 } },
      });
    }
    await tx.statEvent.delete({ where: { id: ev.id } });
  });
  return trackerState(actor, matchId);
}
