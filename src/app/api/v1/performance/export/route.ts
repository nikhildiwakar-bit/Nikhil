import { route } from "@/server/api";
import { db } from "@/server/db";
import { performanceCsv } from "@/server/services/performance";

/**
 * CSV of the performance table (?matchId= or ?tournamentId=). Opens directly in
 * Google Sheets / Excel; with open access it also works with =IMPORTDATA(url).
 */
export const GET = route(async (actor, { query }) => {
  const csv = await performanceCsv(actor, query);
  let name = "jumbish-stats";
  if (query.matchId) {
    const m = await db.match.findFirst({
      where: { id: query.matchId, teamId: actor.teamId },
      select: { opponentName: true, startsAt: true },
    });
    if (m) name = `jumbish-vs-${m.opponentName}-${m.startsAt.toISOString().slice(0, 10)}`;
  } else if (query.tournamentId) {
    const t = await db.tournament.findFirst({
      where: { id: query.tournamentId, teamId: actor.teamId },
      select: { name: true },
    });
    if (t) name = `jumbish-${t.name}`;
  }
  const file = name
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 80);
  return new Response("﻿" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${file}.csv"`,
      "Cache-Control": "no-store",
    },
  });
});
