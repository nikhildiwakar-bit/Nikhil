import "server-only";
import type { MatchStatus, Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { AppError, notFound } from "@/server/errors";
import { type Actor, assertCan } from "@/server/auth/actor";
import {
  matchCreateSchema,
  matchScoreSchema,
  matchStatusSchema,
  matchUpdateSchema,
  rsvpSchema,
  statsBulkSchema,
} from "@/lib/validation/resources";
import { MATCH_STATUSES } from "@/lib/validation/resources";
import { audit } from "./audit";
import { notifyTeam } from "./notifications";
import { parsePagination } from "./pagination";
import { playerScope } from "./players";

async function assertTournamentInTeam(actor: Actor, tournamentId: string | null | undefined) {
  if (!tournamentId) return;
  const ok = await db.tournament.count({ where: { id: tournamentId, teamId: actor.teamId } });
  if (!ok)
    throw new AppError("VALIDATION_ERROR", "Tournament not found", {
      tournamentId: ["Tournament not found"],
    });
}

export async function listMatches(actor: Actor, params: Record<string, unknown> = {}) {
  assertCan(actor, "matches:read");
  const { skip, take, page, pageSize } = parsePagination(params);
  const status = MATCH_STATUSES.find((s) => s === params.status) as MatchStatus | undefined;
  const when = params.when === "upcoming" ? "upcoming" : params.when === "past" ? "past" : "all";
  const now = new Date();
  const where: Prisma.MatchWhereInput = {
    teamId: actor.teamId,
    ...(status && { status }),
    ...(typeof params.tournamentId === "string" &&
      params.tournamentId && { tournamentId: params.tournamentId }),
    // Live matches stay under "upcoming" until they're finished.
    ...(when === "upcoming" && {
      OR: [{ status: "LIVE" }, { status: "SCHEDULED", startsAt: { gte: now } }],
    }),
    ...(when === "past" && {
      status: { not: "LIVE" },
      OR: [{ startsAt: { lt: now } }, { status: "COMPLETED" }],
    }),
  };
  const [items, total] = await db.$transaction([
    db.match.findMany({
      where,
      orderBy: { startsAt: when === "upcoming" ? "asc" : "desc" },
      include: {
        tournament: { select: { id: true, name: true } },
        availability: { select: { status: true, playerId: true } },
      },
      skip,
      take,
    }),
    db.match.count({ where }),
  ]);
  return {
    items: items.map(({ availability, ...m }) => ({
      ...m,
      availabilityCounts: {
        GOING: availability.filter((a) => a.status === "GOING").length,
        MAYBE: availability.filter((a) => a.status === "MAYBE").length,
        NOT_GOING: availability.filter((a) => a.status === "NOT_GOING").length,
      },
      myAvailability: availability.find((a) => a.playerId === actor.playerId)?.status ?? null,
    })),
    total,
    page,
    pageSize,
  };
}

export async function getMatch(actor: Actor, id: string) {
  assertCan(actor, "matches:read");
  const m = await db.match.findFirst({
    where: { id, teamId: actor.teamId },
    include: { tournament: { select: { id: true, name: true } } },
  });
  if (!m) throw notFound("Match");
  return m;
}

export async function createMatch(actor: Actor, input: unknown) {
  assertCan(actor, "matches:manage");
  const data = matchCreateSchema.parse(input);
  await assertTournamentInTeam(actor, data.tournamentId);
  const m = await db.match.create({ data: { ...data, teamId: actor.teamId } });
  await notifyTeam(actor, {
    type: "MATCH",
    title: `Match scheduled vs ${m.opponentName}`,
    body: m.location,
    link: `/matches/${m.id}`,
  });
  await audit(actor.id, "create", "Match", m.id);
  return m;
}

export async function updateMatch(actor: Actor, id: string, input: unknown) {
  assertCan(actor, "matches:manage");
  const data = matchUpdateSchema.parse(input);
  const existing = await getMatch(actor, id);
  await assertTournamentInTeam(actor, data.tournamentId);
  const m = await db.match.update({ where: { id }, data });
  if (data.status === "COMPLETED" && existing.status !== "COMPLETED") await notifyFinal(actor, m);
  await audit(actor.id, "update", "Match", id);
  return m;
}

async function notifyFinal(
  actor: Actor,
  m: { id: string; opponentName: string; ourScore: number | null; theirScore: number | null },
) {
  const score = m.ourScore != null && m.theirScore != null ? ` ${m.ourScore}–${m.theirScore}` : "";
  await notifyTeam(actor, {
    type: "MATCH",
    title: `Final vs ${m.opponentName}${score}`,
    link: `/matches/${m.id}`,
  });
}

const MAX_SCORE = 99;

/**
 * Live scoring: +1 / −1 for either side, applied atomically so two scorers
 * tapping at once can't lose a point. Scoring a scheduled match starts it.
 */
export async function scoreMatch(actor: Actor, id: string, input: unknown) {
  assertCan(actor, "matches:score");
  const { team, delta } = matchScoreSchema.parse(input);
  const m = await getMatch(actor, id);
  if (m.status === "COMPLETED" || m.status === "CANCELLED" || m.status === "POSTPONED") {
    throw new AppError("BAD_REQUEST", "Reopen the match (set it live) before changing the score");
  }
  const field = team === "us" ? "ourScore" : "theirScore";
  await db.$transaction(async (tx) => {
    await tx.match.updateMany({ where: { id, [field]: null }, data: { [field]: 0 } });
    const other = team === "us" ? "theirScore" : "ourScore";
    await tx.match.updateMany({ where: { id, [other]: null }, data: { [other]: 0 } });
    const res =
      delta === 1
        ? await tx.match.updateMany({
            where: { id, [field]: { lt: MAX_SCORE } },
            data: { [field]: { increment: 1 }, status: "LIVE" },
          })
        : await tx.match.updateMany({
            where: { id, [field]: { gt: 0 } },
            data: { [field]: { decrement: 1 }, status: "LIVE" },
          });
    if (res.count === 0)
      throw new AppError(
        "BAD_REQUEST",
        delta === 1 ? "Score can't go above 99" : "Score is already 0",
      );
  });
  return getMatch(actor, id);
}

/** Start, finish or reset a match from the sideline. Finishing notifies the team. */
export async function setMatchStatus(actor: Actor, id: string, input: unknown) {
  assertCan(actor, "matches:score");
  const { status } = matchStatusSchema.parse(input);
  const existing = await getMatch(actor, id);
  const m = await db.match.update({
    where: { id },
    data: {
      status,
      ...(status === "LIVE" && existing.ourScore == null && { ourScore: 0, theirScore: 0 }),
    },
  });
  if (status === "COMPLETED" && existing.status !== "COMPLETED") await notifyFinal(actor, m);
  await audit(actor.id, "status", "Match", id, { status });
  return m;
}

/** A player says whether they can play a match. Closes when the match starts. */
export async function setAvailability(actor: Actor, matchId: string, input: unknown) {
  if (!actor.playerId) throw new AppError("BAD_REQUEST", "Only players can set availability");
  const { status, note } = rsvpSchema.parse(input);
  const m = await getMatch(actor, matchId);
  if (m.status !== "SCHEDULED" || m.startsAt.getTime() <= Date.now()) {
    throw new AppError("BAD_REQUEST", "Availability has closed for this match");
  }
  return db.matchAvailability.upsert({
    where: { matchId_playerId: { matchId, playerId: actor.playerId } },
    create: { matchId, playerId: actor.playerId, status, note: note ?? null },
    update: { status, note: note ?? null },
  });
}

export async function clearAvailability(actor: Actor, matchId: string) {
  if (!actor.playerId) throw new AppError("BAD_REQUEST", "Only players can set availability");
  await getMatch(actor, matchId);
  await db.matchAvailability.deleteMany({ where: { matchId, playerId: actor.playerId } });
}

/** Availability per player in the actor's scope (players see only themselves). */
export async function getMatchAvailability(actor: Actor, matchId: string) {
  await getMatch(actor, matchId);
  const players = await db.player.findMany({
    where: { AND: [playerScope(actor), { status: { in: ["ACTIVE", "INJURED"] } }] },
    orderBy: [{ jerseyNumber: { sort: "asc", nulls: "last" } }, { fullName: "asc" }],
    select: {
      id: true,
      fullName: true,
      jerseyNumber: true,
      status: true,
      availability: { where: { matchId }, select: { status: true, note: true } },
    },
  });
  return players.map(({ availability, ...p }) => ({ ...p, availability: availability[0] ?? null }));
}

export async function deleteMatch(actor: Actor, id: string) {
  assertCan(actor, "matches:manage");
  await getMatch(actor, id);
  await db.match.delete({ where: { id } });
  await audit(actor.id, "delete", "Match", id);
}

/** Stat lines for a match, limited to the players the actor may see. */
export async function getMatchStats(actor: Actor, matchId: string) {
  await getMatch(actor, matchId);
  return db.matchStatistic.findMany({
    where: { matchId, player: playerScope(actor) },
    include: { player: { select: { id: true, fullName: true, jerseyNumber: true } } },
    orderBy: [{ goals: "desc" }, { assists: "desc" }],
  });
}

export async function saveMatchStats(actor: Actor, matchId: string, input: unknown) {
  assertCan(actor, "stats:manage");
  const { stats } = statsBulkSchema.parse(input);
  await getMatch(actor, matchId);
  const ids = [...new Set(stats.map((s) => s.playerId))];
  const allowed = await db.player.count({
    where: { AND: [playerScope(actor), { id: { in: ids } }] },
  });
  if (allowed !== ids.length)
    throw new AppError("FORBIDDEN", "You can only record stats for your players");
  await db.$transaction(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- pointsPlayed is derived from O + D
    stats.map(({ playerId, pointsPlayed: _pp, ...s }) =>
      db.matchStatistic.upsert({
        where: { matchId_playerId: { matchId, playerId } },
        // Points played is always O + D points (kept consistent by a DB check).
        create: { matchId, playerId, ...s, pointsPlayed: (s.oPoints ?? 0) + (s.dPoints ?? 0) },
        update:
          s.oPoints !== undefined || s.dPoints !== undefined
            ? {
                ...s,
                oPoints: s.oPoints ?? 0,
                dPoints: s.dPoints ?? 0,
                pointsPlayed: (s.oPoints ?? 0) + (s.dPoints ?? 0),
              }
            : s,
      }),
    ),
  );
  await audit(actor.id, "save_stats", "Match", matchId, { count: stats.length });
  return getMatchStats(actor, matchId);
}

/** Team leaderboard and record (scope-aware). */
export async function teamStats(actor: Actor) {
  assertCan(actor, "matches:read");
  const [completed, leaders] = await Promise.all([
    db.match.findMany({
      where: { teamId: actor.teamId, status: "COMPLETED" },
      select: { ourScore: true, theirScore: true },
    }),
    db.matchStatistic.groupBy({
      by: ["playerId"],
      where: { played: true, player: playerScope(actor) },
      _sum: { goals: true, assists: true, blocks: true, catches: true, turnovers: true },
      _count: { _all: true },
    }),
  ]);
  let wins = 0,
    losses = 0,
    draws = 0,
    pointsFor = 0,
    pointsAgainst = 0;
  for (const m of completed) {
    if (m.ourScore == null || m.theirScore == null) continue;
    pointsFor += m.ourScore;
    pointsAgainst += m.theirScore;
    if (m.ourScore > m.theirScore) wins++;
    else if (m.ourScore < m.theirScore) losses++;
    else draws++;
  }
  const players = await db.player.findMany({
    where: { id: { in: leaders.map((l) => l.playerId) } },
    select: { id: true, fullName: true, jerseyNumber: true },
  });
  const byId = new Map(players.map((p) => [p.id, p]));
  const leaderboard = leaders
    .map((l) => ({
      player: byId.get(l.playerId)!,
      matches: l._count._all,
      goals: l._sum.goals ?? 0,
      assists: l._sum.assists ?? 0,
      blocks: l._sum.blocks ?? 0,
      catches: l._sum.catches ?? 0,
      turnovers: l._sum.turnovers ?? 0,
    }))
    .filter((l) => l.player)
    .sort((a, b) => b.goals + b.assists - (a.goals + a.assists));
  return {
    record: { wins, losses, draws, played: wins + losses + draws, pointsFor, pointsAgainst },
    leaderboard,
  };
}
