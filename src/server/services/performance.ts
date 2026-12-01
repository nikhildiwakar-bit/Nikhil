import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { type Actor, assertCan } from "@/server/auth/actor";
import { playerScope } from "./players";

export const STAT_COLUMNS = [
  { key: "matches", label: "Matches", short: "MP" },
  { key: "pointsPlayed", label: "Points played", short: "Pts" },
  { key: "oPoints", label: "O points", short: "O" },
  { key: "dPoints", label: "D points", short: "D" },
  { key: "goals", label: "Goals", short: "G" },
  { key: "assists", label: "Assists", short: "A" },
  { key: "blocks", label: "Blocks", short: "Blk" },
  { key: "hucks", label: "Hucks", short: "Huck" },
  { key: "skies", label: "Skies", short: "Sky" },
  { key: "catches", label: "Catches", short: "Ctch" },
  { key: "drops", label: "Drops", short: "Drop" },
  { key: "turnovers", label: "Turnovers", short: "TO" },
  { key: "plusMinus", label: "Plus/minus", short: "+/−" },
] as const;
export type StatKey = (typeof STAT_COLUMNS)[number]["key"];

const SUMMED = [
  "pointsPlayed",
  "oPoints",
  "dPoints",
  "goals",
  "assists",
  "blocks",
  "hucks",
  "skies",
  "catches",
  "drops",
  "turnovers",
] as const;

/**
 * One row per player with totals across the selected matches
 * (a tournament, one match, or everything). Scoped like other player data.
 * Plus/minus = goals + assists + blocks − turnovers − drops.
 */
export async function performanceStats(actor: Actor, params: Record<string, unknown> = {}) {
  assertCan(actor, "matches:read");
  const tournamentId =
    typeof params.tournamentId === "string" && params.tournamentId
      ? params.tournamentId
      : undefined;
  const matchId = typeof params.matchId === "string" && params.matchId ? params.matchId : undefined;
  const matchWhere: Prisma.MatchWhereInput = {
    teamId: actor.teamId,
    ...(tournamentId && { tournamentId }),
    ...(matchId && { id: matchId }),
  };
  const scope = playerScope(actor);
  const [players, groups, matchCount] = await Promise.all([
    db.player.findMany({
      where: scope,
      orderBy: [{ jerseyNumber: { sort: "asc", nulls: "last" } }, { fullName: "asc" }],
      select: { id: true, fullName: true, jerseyNumber: true, photoUrl: true },
    }),
    db.matchStatistic.groupBy({
      by: ["playerId"],
      where: { played: true, match: matchWhere, player: scope },
      _sum: Object.fromEntries(SUMMED.map((k) => [k, true])) as Record<
        (typeof SUMMED)[number],
        true
      >,
      _count: { _all: true },
    }),
    db.match.count({ where: { ...matchWhere, stats: { some: {} } } }),
  ]);
  const byId = new Map(groups.map((g) => [g.playerId, g]));
  const rows = players.map((p) => {
    const g = byId.get(p.id);
    const sum = Object.fromEntries(SUMMED.map((k) => [k, g?._sum[k] ?? 0])) as Record<
      (typeof SUMMED)[number],
      number
    >;
    return {
      player: p,
      matches: g?._count._all ?? 0,
      ...sum,
      plusMinus: sum.goals + sum.assists + sum.blocks - sum.turnovers - sum.drops,
    };
  });
  const sort = (typeof params.sort === "string" ? params.sort : "plusMinus") as StatKey | "name";
  rows.sort((a, b) =>
    sort === "name"
      ? a.player.fullName.localeCompare(b.player.fullName)
      : (b[sort as StatKey] ?? 0) - (a[sort as StatKey] ?? 0) ||
        a.player.fullName.localeCompare(b.player.fullName),
  );
  return { rows, matchCount, sort };
}

/** Spreadsheet-safe CSV (cells starting with = + - @ are prefixed so Sheets/Excel never run them as formulas). */
export function toCsv(header: string[], rows: (string | number | null | undefined)[][]) {
  const cell = (v: string | number | null | undefined) => {
    let s = v == null ? "" : String(v);
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

export async function performanceCsv(actor: Actor, params: Record<string, unknown>) {
  const { rows } = await performanceStats(actor, { ...params, sort: params.sort ?? "name" });
  return toCsv(
    ["Player", "Jersey", ...STAT_COLUMNS.map((c) => c.label)],
    rows.map((r) => [
      r.player.fullName,
      r.player.jerseyNumber,
      ...STAT_COLUMNS.map((c) => r[c.key]),
    ]),
  );
}
