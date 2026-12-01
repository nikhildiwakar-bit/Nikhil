import type { Metadata } from "next";
import Link from "next/link";
import { Disc3, Plus } from "lucide-react";
import { MatchStatusBadge, ResultBadge } from "@/components/data/badges";
import { Card } from "@/components/ui/card";
import { LinkButton } from "@/components/ui/link-button";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { requirePageActor } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { getTimezone, load } from "@/server/page";
import { listTournaments } from "@/server/services/tournaments";
import { RsvpButtons } from "@/components/training/rsvp-buttons";
import { Badge } from "@/components/ui/badge";
import { listMatches } from "@/server/services/matches";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Matches" };

export default async function MatchesPage({
  searchParams,
}: {
  searchParams: Promise<{ when?: string; tournamentId?: string }>;
}) {
  const actor = await requirePageActor();
  const sp = await searchParams;
  const when = sp.when === "past" ? "past" : "upcoming";
  const tournamentId = sp.tournamentId ?? "";
  const [{ items }, tz, tournaments] = await Promise.all([
    load(listMatches(actor, { when, tournamentId, pageSize: 50 })),
    getTimezone(actor.teamId),
    load(listTournaments(actor, { pageSize: 100 })),
  ]);
  const canManage = can(actor.role, "matches:manage");
  return (
    <>
      <PageHeader
        title="Matches"
        description="Fixtures, scores and results."
        actions={
          canManage && (
            <LinkButton href="/matches/new">
              <Plus className="h-4 w-4" /> New match
            </LinkButton>
          )
        }
      />
      <nav aria-label="Filter matches" className="mb-4 inline-flex rounded-md border p-1">
        {(
          [
            ["upcoming", "Upcoming"],
            ["past", "Results"],
          ] as const
        ).map(([w, label]) => (
          <Link
            key={w}
            href={`/matches?when=${w}${tournamentId ? `&tournamentId=${tournamentId}` : ""}`}
            aria-current={when === w ? "page" : undefined}
            className={cn(
              "rounded px-4 py-1.5 text-sm font-medium",
              when === w
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </Link>
        ))}
      </nav>
      {tournaments.items.length > 0 && (
        <form className="mb-4 flex gap-2 sm:ml-3 sm:inline-flex">
          <input type="hidden" name="when" value={when} />
          <select
            name="tournamentId"
            defaultValue={tournamentId}
            aria-label="Filter by tournament"
            className="h-10 rounded-md border bg-surface px-3 text-sm"
          >
            <option value="">All matches</option>
            {tournaments.items.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <button className="h-10 rounded-md border px-4 text-sm font-medium hover:bg-muted">
            Filter
          </button>
        </form>
      )}
      {items.length === 0 ? (
        <EmptyState
          icon={Disc3}
          title={when === "upcoming" ? "No upcoming matches" : "No results yet"}
        />
      ) : (
        <Card className="divide-y p-0">
          {items.map((m) => {
            const open = m.status === "SCHEDULED" && m.startsAt.getTime() > Date.now();
            return (
              <div
                key={m.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <Link href={`/matches/${m.id}`} className="group min-w-0">
                  <p className="truncate font-medium group-hover:text-primary group-hover:underline">
                    vs {m.opponentName}
                    {m.status === "LIVE" && m.ourScore != null && (
                      <span className="ml-2 font-display font-bold tabular-nums text-primary">
                        {m.ourScore}–{m.theirScore}
                      </span>
                    )}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {formatDateTime(m.startsAt, tz)} · {m.location}
                    {m.tournament ? ` · ${m.tournament.name}` : ""}
                    {m.round ? ` (${m.round})` : ""}
                  </p>
                </Link>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {m.status === "COMPLETED" ? (
                    <ResultBadge us={m.ourScore} them={m.theirScore} />
                  ) : m.status === "LIVE" ? (
                    <Badge tone="danger">
                      <span
                        className="mr-1.5 h-1.5 w-1.5 animate-pulse rounded-full bg-danger"
                        aria-hidden
                      />{" "}
                      Live
                    </Badge>
                  ) : actor.playerId && open ? (
                    <RsvpButtons
                      url={`/api/v1/matches/${m.id}/availability`}
                      current={m.myAvailability}
                      size="sm"
                      label="Can you play?"
                    />
                  ) : m.status === "SCHEDULED" && when === "upcoming" ? (
                    <>
                      <Badge tone="success">{m.availabilityCounts.GOING} available</Badge>
                      <Badge tone="danger">{m.availabilityCounts.NOT_GOING} out</Badge>
                    </>
                  ) : (
                    <MatchStatusBadge status={m.status} />
                  )}
                </div>
              </div>
            );
          })}
        </Card>
      )}
    </>
  );
}
