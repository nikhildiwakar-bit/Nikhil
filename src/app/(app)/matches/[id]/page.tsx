import type { Metadata } from "next";
import Link from "next/link";
import { Activity, BarChart3, Trash2 } from "lucide-react";
import { LinkButton } from "@/components/ui/link-button";

import { Td, Th, THead, Table, Tr } from "@/components/data/table";
import { ActionButton } from "@/components/forms/action-button";
import { ResourceForm } from "@/components/forms/resource-form";
import { matchFields } from "@/components/matches/match-fields";
import { StatsForm } from "@/components/matches/stats-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requirePageActor } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { getTimezone, load } from "@/server/page";
import { getMatch, getMatchAvailability, getMatchStats } from "@/server/services/matches";
import { getSettings } from "@/server/services/settings";
import { LiveScoreboard } from "@/components/matches/live-scoreboard";
import { RsvpButtons } from "@/components/training/rsvp-buttons";
import { Badge } from "@/components/ui/badge";
import { listPlayers } from "@/server/services/players";
import { listTournaments } from "@/server/services/tournaments";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Match" };

export default async function MatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePageActor();
  const [m, stats, tz] = await Promise.all([
    load(getMatch(actor, id)),
    load(getMatchStats(actor, id)),
    getTimezone(actor.teamId),
  ]);
  const canManage = can(actor.role, "matches:manage");
  const canStats = can(actor.role, "stats:manage");
  const [players, tournaments] = await Promise.all([
    canStats
      ? load(listPlayers(actor, { pageSize: 100 })).then((r) =>
          r.items.filter((p) => p.status !== "ALUMNI"),
        )
      : [],
    canManage ? load(listTournaments(actor, { pageSize: 100 })).then((r) => r.items) : [],
  ]);
  const byPlayer = new Map(stats.map((s) => [s.playerId, s]));
  const [availability, settings] = await Promise.all([
    load(getMatchAvailability(actor, id)),
    getSettings(actor),
  ]);
  const mine = availability.find((p) => p.id === actor.playerId);
  const availabilityOpen = m.status === "SCHEDULED" && m.startsAt.getTime() > Date.now();
  const avail = {
    GOING: availability.filter((p) => p.availability?.status === "GOING"),
    MAYBE: availability.filter((p) => p.availability?.status === "MAYBE"),
    NOT_GOING: availability.filter((p) => p.availability?.status === "NOT_GOING"),
    NONE: availability.filter((p) => !p.availability),
  };

  return (
    <>
      <PageHeader
        title={`vs ${m.opponentName}`}
        description={`${formatDateTime(m.startsAt, tz)} · ${m.location}${m.round ? ` · ${m.round}` : ""}`}
        actions={
          <>
            {canStats && m.status !== "COMPLETED" && m.status !== "CANCELLED" && (
              <LinkButton href={`/matches/${id}/track`}>
                <Activity className="h-4 w-4" /> Track live stats
              </LinkButton>
            )}
            <LinkButton
              href={`/stats?matchId=${id}`}
              className="bg-muted text-foreground hover:bg-muted/70"
            >
              <BarChart3 className="h-4 w-4" /> Stats & export
            </LinkButton>
            {canManage && (
              <ActionButton
                variant="danger"
                method="DELETE"
                url={`/api/v1/matches/${id}`}
                confirm="Delete this match and its stats?"
                successMessage="Match deleted"
                redirectTo="/matches"
              >
                <Trash2 className="h-4 w-4" /> Delete
              </ActionButton>
            )}
          </>
        }
      />
      {m.tournament && (
        <p className="-mt-3 mb-4 text-sm">
          Part of{" "}
          <Link
            href={`/tournaments/${m.tournament.id}`}
            className="font-medium text-primary hover:underline"
          >
            {m.tournament.name}
          </Link>
        </p>
      )}
      <LiveScoreboard
        match={m}
        canScore={can(actor.role, "matches:score")}
        teamName={settings.teamName}
      />

      {actor.playerId && availabilityOpen && (
        <Card className="mb-6 flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-medium">Can you play?</p>
            <p className="text-sm text-muted-foreground">
              Helps the coach pick the squad. Tap again to clear.
            </p>
          </div>
          <RsvpButtons
            url={`/api/v1/matches/${id}/availability`}
            current={mine?.availability?.status ?? null}
            label="Can you play?"
          />
        </Card>
      )}

      {canStats && m.status !== "CANCELLED" && (
        <Card className="mb-6">
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle>Availability</CardTitle>
            <div className="flex gap-1.5">
              <Badge tone="success">{avail.GOING.length} available</Badge>
              <Badge tone="warning">{avail.MAYBE.length} maybe</Badge>
              <Badge tone="danger">{avail.NOT_GOING.length} out</Badge>
              <Badge>{avail.NONE.length} no reply</Badge>
            </div>
          </CardHeader>
          <CardContent className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            {(
              [
                ["Available", avail.GOING],
                ["Maybe", avail.MAYBE],
                ["Can't play", avail.NOT_GOING],
                ["No reply", avail.NONE],
              ] as const
            ).map(([label, list]) => (
              <div key={label}>
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {label}
                </p>
                {list.length ? (
                  <ul className="space-y-0.5">
                    {list.map((p) => (
                      <li key={p.id}>
                        {p.fullName}
                        {p.availability?.note && (
                          <span className="text-muted-foreground"> · {p.availability.note}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-muted-foreground">—</p>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {canStats ? (
        <Card>
          <CardHeader>
            <CardTitle>Player stats</CardTitle>
          </CardHeader>
          <CardContent>
            <StatsForm
              matchId={id}
              rows={players.map((p) => ({
                id: p.id,
                fullName: p.fullName,
                jerseyNumber: p.jerseyNumber,
                line: byPlayer.get(p.id) ?? null,
              }))}
            />
          </CardContent>
        </Card>
      ) : stats.length > 0 ? (
        <Table>
          <THead>
            <tr>
              <Th>Player</Th>
              <Th>Pts</Th>
              <Th>O</Th>
              <Th>D</Th>
              <Th>G</Th>
              <Th>A</Th>
              <Th>Blk</Th>
              <Th>Huck</Th>
              <Th>Sky</Th>
              <Th>Catch</Th>
              <Th>Drop</Th>
              <Th>TO</Th>
            </tr>
          </THead>
          <tbody>
            {stats.map((s) => (
              <Tr key={s.id}>
                <Td>{s.player.fullName}</Td>
                <Td>{s.pointsPlayed}</Td>
                <Td>{s.oPoints}</Td>
                <Td>{s.dPoints}</Td>
                <Td>{s.goals}</Td>
                <Td>{s.assists}</Td>
                <Td>{s.blocks}</Td>
                <Td>{s.hucks}</Td>
                <Td>{s.skies}</Td>
                <Td>{s.catches}</Td>
                <Td>{s.drops}</Td>
                <Td>{s.turnovers}</Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      ) : (
        <p className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
          No stats recorded for you in this match.
        </p>
      )}

      {canManage && (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>Update match</CardTitle>
          </CardHeader>
          <CardContent>
            <ResourceForm
              fields={matchFields(tournaments, m)}
              method="PATCH"
              action={`/api/v1/matches/${id}`}
              submitLabel="Save match"
              successMessage="Match updated"
            />
          </CardContent>
        </Card>
      )}
    </>
  );
}
