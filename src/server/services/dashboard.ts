import "server-only";
import { db } from "@/server/db";
import type { Actor } from "@/server/auth/actor";
import { can } from "@/server/auth/permissions";
import { attendanceSummary } from "./training";
import { playerScope } from "./players";

/** Everything the dashboard needs, in one round of parallel queries, scoped by role. */
export async function getDashboard(actor: Actor) {
  const now = new Date();
  const [
    playerCounts,
    upcomingMatches,
    recentResults,
    upcomingTraining,
    announcements,
    attendance,
    myStats,
  ] = await Promise.all([
    db.player.groupBy({ by: ["status"], where: playerScope(actor), _count: { _all: true } }),
    db.match.findMany({
      // Live matches stay "upcoming" until they're finished.
      where: {
        teamId: actor.teamId,
        OR: [{ status: "LIVE" }, { status: "SCHEDULED", startsAt: { gte: now } }],
      },
      orderBy: { startsAt: "asc" },
      take: 4,
    }),
    db.match.findMany({
      where: { teamId: actor.teamId, status: "COMPLETED" },
      orderBy: { startsAt: "desc" },
      take: 4,
    }),
    db.trainingSession.findMany({
      where: { teamId: actor.teamId, endsAt: { gte: now }, cancelled: false },
      orderBy: { startsAt: "asc" },
      take: 4,
      include: { coach: { select: { fullName: true } } },
    }),
    db.announcement.findMany({
      where: { teamId: actor.teamId },
      orderBy: [{ pinned: "desc" }, { createdAt: "desc" }],
      take: 3,
    }),
    attendanceSummary(actor),
    actor.playerId
      ? db.matchStatistic.aggregate({
          where: { playerId: actor.playerId, played: true },
          _sum: { goals: true, assists: true, blocks: true, catches: true },
          _count: { _all: true },
        })
      : null,
  ]);
  const totalPlayers = playerCounts.reduce((s, g) => s + g._count._all, 0);
  const activePlayers = playerCounts.find((g) => g.status === "ACTIVE")?._count._all ?? 0;
  return {
    playerLabel: can(actor.role, "players:read:all")
      ? "Players"
      : actor.role === "COACH"
        ? "My players"
        : null,
    totalPlayers,
    activePlayers,
    upcomingMatches,
    recentResults,
    upcomingTraining,
    announcements,
    attendance,
    myStats: myStats
      ? {
          matches: myStats._count._all,
          goals: myStats._sum.goals ?? 0,
          assists: myStats._sum.assists ?? 0,
          blocks: myStats._sum.blocks ?? 0,
          catches: myStats._sum.catches ?? 0,
        }
      : null,
  };
}
