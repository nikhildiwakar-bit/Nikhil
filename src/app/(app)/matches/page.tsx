import type { Metadata } from "next";
import Link from "next/link";
import { Disc3, Plus } from "lucide-react";
import { MatchStatusBadge, ResultBadge } from "@/components/data/badges";
import { ListRow } from "@/components/data/section";
import { Card } from "@/components/ui/card";
import { LinkButton } from "@/components/ui/link-button";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { requirePageActor } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { getTimezone, load } from "@/server/page";
import { listMatches } from "@/server/services/matches";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Matches" };

export default async function MatchesPage({
  searchParams,
}: {
  searchParams: Promise<{ when?: string }>;
}) {
  const actor = await requirePageActor();
  const when = (await searchParams).when === "past" ? "past" : "upcoming";
  const [{ items }, tz] = await Promise.all([
    load(listMatches(actor, { when, pageSize: 50 })),
    getTimezone(actor.teamId),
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
            href={`/matches?when=${w}`}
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
      {items.length === 0 ? (
        <EmptyState
          icon={Disc3}
          title={when === "upcoming" ? "No upcoming matches" : "No results yet"}
        />
      ) : (
        <Card className="p-2">
          {items.map((m) => (
            <ListRow
              key={m.id}
              href={`/matches/${m.id}`}
              title={`vs ${m.opponentName}`}
              meta={`${formatDateTime(m.startsAt, tz)} · ${m.location}${m.tournament ? ` · ${m.tournament.name}` : ""}${m.round ? ` (${m.round})` : ""}`}
              right={
                m.status === "COMPLETED" ? (
                  <ResultBadge us={m.ourScore} them={m.theirScore} />
                ) : (
                  <MatchStatusBadge status={m.status} />
                )
              }
            />
          ))}
        </Card>
      )}
    </>
  );
}
