import "server-only";
import type { MatchStatus, Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { AppError, notFound } from "@/server/errors";
import { type Actor, assertCan } from "@/server/auth/actor";
import { matchCreateSchema, matchUpdateSchema, statsBulkSchema } from "@/lib/validation/resources";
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
    ...(when === "upcoming" && { startsAt: { gte: now }, status: { in: ["SCHEDULED", "LIVE"] } }),
    ...(when === "past" && { OR: [{ startsAt: { lt: now } }, { status: "COMPLETED" }] }),
  };
  const [items, total] = await db.$transaction([
    db.match.findMany({
      where,
      orderBy: { startsAt: when === "upcoming" ? "asc" : "desc" },
      include: { tournament: { select: { id: true, name: true } } },
      skip,
      take,
    }),
    db.match.count({ where }),
  ]);
  return { items, total, page, pageSize };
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
  if (data.status === "COMPLETED" && existing.status !== "COMPLETED") {
    const score =
      m.ourScore != null && m.theirScore != null ? ` ${m.ourScore}–${m.theirScore}` : "";
    await notifyTeam(actor, {
      type: "MATCH",
      title: `Final vs ${m.opponentName}${score}`,
      link: `/matches/${m.id}`,
    });
  }
  await audit(actor.id, "update", "Match", id);
  return m;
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
    stats.map(({ playerId, ...s }) =>
      db.matchStatistic.upsert({
        where: { matchId_playerId: { matchId, playerId } },
        create: { matchId, playerId, ...s },
        update: s,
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
