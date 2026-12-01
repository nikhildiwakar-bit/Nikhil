import type { Metadata } from "next";
import Link from "next/link";
import { Trash2 } from "lucide-react";
import { MatchStatusBadge } from "@/components/data/badges";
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
import { getMatch, getMatchStats } from "@/server/services/matches";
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
  const scored = m.ourScore != null && m.theirScore != null;

  return (
    <>
      <PageHeader
        title={`vs ${m.opponentName}`}
        description={`${formatDateTime(m.startsAt, tz)} · ${m.location}${m.round ? ` · ${m.round}` : ""}`}
        actions={
          canManage && (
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
          )
        }
      />
      <Card className="mb-6 flex flex-col items-center gap-2 p-6 sm:flex-row sm:justify-between">
        <div className="text-center sm:text-left">
          <MatchStatusBadge status={m.status} />
          {m.tournament && (
            <p className="mt-2 text-sm">
              Part of{" "}
              <Link
                href={`/tournaments/${m.tournament.id}`}
                className="font-medium text-primary hover:underline"
              >
                {m.tournament.name}
              </Link>
            </p>
          )}
        </div>
        <p className="font-display text-5xl font-extrabold tabular-nums">
          {scored ? `${m.ourScore} – ${m.theirScore}` : "– : –"}
        </p>
        {m.spiritScore != null ? (
          <p className="text-sm text-muted-foreground">Spirit {m.spiritScore}/20</p>
        ) : (
          <span />
        )}
      </Card>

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
              <Th>G</Th>
              <Th>A</Th>
              <Th>Blk</Th>
              <Th>Catch</Th>
              <Th>TO</Th>
            </tr>
          </THead>
          <tbody>
            {stats.map((s) => (
              <Tr key={s.id}>
                <Td>{s.player.fullName}</Td>
                <Td>{s.goals}</Td>
                <Td>{s.assists}</Td>
                <Td>{s.blocks}</Td>
                <Td>{s.catches}</Td>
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
