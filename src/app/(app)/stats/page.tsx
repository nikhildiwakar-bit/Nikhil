import type { Metadata } from "next";
import Link from "next/link";
import { Activity, ArrowDown } from "lucide-react";
import { SheetsExport } from "@/components/stats/sheets-export";
import { Avatar } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { requirePageActor } from "@/server/auth/current-user";
import { isOpenAccess } from "@/server/auth/mode";
import { getTimezone, load } from "@/server/page";
import { listMatches } from "@/server/services/matches";
import { STAT_COLUMNS, type StatKey, performanceStats } from "@/server/services/performance";
import { listTournaments } from "@/server/services/tournaments";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Statistics" };

const LEADERS: { key: StatKey; label: string }[] = [
  { key: "pointsPlayed", label: "Most points played" },
  { key: "goals", label: "Top scorer" },
  { key: "assists", label: "Top assister" },
  { key: "blocks", label: "Most blocks" },
  { key: "hucks", label: "Most hucks" },
];

export default async function StatsPage({
  searchParams,
}: {
  searchParams: Promise<{ tournamentId?: string; matchId?: string; sort?: string }>;
}) {
  const actor = await requirePageActor();
  const f = await searchParams;
  const [data, tournaments, matches, tz] = await Promise.all([
    load(performanceStats(actor, f)),
    load(listTournaments(actor, { pageSize: 100 })),
    load(listMatches(actor, { pageSize: 100, when: "all", tournamentId: f.tournamentId ?? "" })),
    getTimezone(actor.teamId),
  ]);
  const played = data.rows.filter((r) => r.matches > 0);
  const scopeLabel = f.matchId
    ? `vs ${matches.items.find((m) => m.id === f.matchId)?.opponentName ?? "match"}`
    : f.tournamentId
      ? (tournaments.items.find((t) => t.id === f.tournamentId)?.name ?? "Tournament")
      : "All matches";
  const qs = (extra: Record<string, string>) =>
    new URLSearchParams(
      Object.fromEntries(Object.entries({ ...f, ...extra }).filter(([, v]) => v)),
    ).toString();
  const exportQuery = new URLSearchParams(
    Object.fromEntries(
      Object.entries({ tournamentId: f.tournamentId ?? "", matchId: f.matchId ?? "" }).filter(
        ([, v]) => v,
      ),
    ),
  ).toString();
  const day = (d: Date) =>
    new Intl.DateTimeFormat("en-IN", { timeZone: tz, day: "numeric", month: "short" }).format(d);

  return (
    <>
      <PageHeader
        title="Performance statistics"
        description={`${scopeLabel} · ${data.matchCount} match${data.matchCount === 1 ? "" : "es"} with stats · ${played.length} players`}
        actions={<SheetsExport query={exportQuery} openAccess={isOpenAccess()} />}
      />

      <form
        className="mb-6 grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
        aria-label="Filter statistics"
      >
        <select
          name="tournamentId"
          defaultValue={f.tournamentId ?? ""}
          aria-label="Tournament"
          className="h-10 rounded-md border bg-surface px-3 text-sm"
        >
          <option value="">All tournaments</option>
          {tournaments.items.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <select
          name="matchId"
          defaultValue={f.matchId ?? ""}
          aria-label="Match"
          className="h-10 rounded-md border bg-surface px-3 text-sm"
        >
          <option value="">All matches{f.tournamentId ? " in this tournament" : ""}</option>
          {matches.items.map((m) => (
            <option key={m.id} value={m.id}>
              vs {m.opponentName} · {day(m.startsAt)}
            </option>
          ))}
        </select>
        <button className="h-10 rounded-md border px-5 text-sm font-medium hover:bg-muted">
          Apply
        </button>
      </form>

      {played.length === 0 ? (
        <EmptyState
          icon={Activity}
          title="No stats yet"
          description="Open a match and use “Track live stats” during the game, or enter stats on the match page afterwards."
        />
      ) : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            {LEADERS.map(({ key, label }) => {
              const top = [...played].sort((a, b) => b[key] - a[key])[0]!;
              return (
                <Card key={key} className="p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {label}
                  </p>
                  {top[key] > 0 ? (
                    <div className="mt-3 flex items-center gap-3">
                      <Avatar
                        name={top.player.fullName}
                        photoUrl={top.player.photoUrl}
                        fallback={top.player.jerseyNumber ?? top.player.fullName[0]}
                        className="h-10 w-10 text-sm"
                      />
                      <div className="min-w-0">
                        <p className="font-display text-3xl font-extrabold italic leading-none">
                          {top[key]}
                        </p>
                        <p className="truncate text-sm">{top.player.fullName}</p>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-3 text-sm text-muted-foreground">None yet</p>
                  )}
                </Card>
              );
            })}
          </div>

          <div className="overflow-x-auto rounded-xl border bg-surface">
            <table className="w-full min-w-[980px] text-sm">
              <thead className="border-b bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="sticky left-0 z-10 bg-muted px-4 py-3 text-left">
                    <Link href={`/stats?${qs({ sort: "name" })}`} className="hover:text-foreground">
                      Player
                    </Link>
                  </th>
                  {STAT_COLUMNS.map((c) => (
                    <th key={c.key} scope="col" className="px-2 py-3 text-right" title={c.label}>
                      <Link
                        href={`/stats?${qs({ sort: c.key })}`}
                        className={cn(
                          "inline-flex items-center gap-0.5 hover:text-foreground",
                          data.sort === c.key && "text-primary",
                        )}
                      >
                        {c.short}
                        {data.sort === c.key && (
                          <ArrowDown className="h-3 w-3" aria-label="sorted" />
                        )}
                      </Link>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr
                    key={r.player.id}
                    className={cn(
                      "border-b last:border-0 hover:bg-muted/40",
                      r.matches === 0 && "text-muted-foreground",
                    )}
                  >
                    <td className="sticky left-0 z-10 bg-surface px-4 py-2.5">
                      <Link
                        href={`/players/${r.player.id}`}
                        className="flex items-center gap-2.5 font-medium hover:text-primary"
                      >
                        <span className="w-6 font-display text-base font-extrabold italic text-muted-foreground">
                          {r.player.jerseyNumber ?? "–"}
                        </span>
                        <span className="truncate">{r.player.fullName}</span>
                      </Link>
                    </td>
                    {STAT_COLUMNS.map((c) => (
                      <td
                        key={c.key}
                        className={cn(
                          "px-2 py-2.5 text-right tabular-nums",
                          data.sort === c.key && "font-semibold text-foreground",
                          c.key === "plusMinus" && r.plusMinus > 0 && "text-success",
                          c.key === "plusMinus" && r.plusMinus < 0 && "text-danger",
                        )}
                      >
                        {c.key === "plusMinus" && r.plusMinus > 0 ? `+${r.plusMinus}` : r[c.key]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            MP = matches played · Pts = points on the field (O = started on offence, D = on defence)
            · +/− = goals + assists + blocks − turnovers − drops. Click a column to sort.
          </p>
        </>
      )}
    </>
  );
}
