import type { Player } from "@prisma/client";
import { PlayerStatusBadge, ResultBadge } from "@/components/data/badges";
import { StatCard } from "@/components/data/stat-card";
import { Td, Th, THead, Table, Tr } from "@/components/data/table";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar } from "@/components/ui/avatar";
import { formatDate, formatDateTime, titleCase } from "@/lib/format";
import type { getPlayerStats } from "@/server/services/players";

type Stats = Awaited<ReturnType<typeof getPlayerStats>>;

export function PlayerProfile({
  player,
  stats,
  tz,
  photoAction,
}: {
  /** e.g. a "Change photo" button, shown beside the name. */
  photoAction?: React.ReactNode;
  player: Player & { coaches?: { id: string; fullName: string }[] };
  stats: Stats;
  tz: string;
}) {
  const details: [string, string | null][] = [
    ["Jersey", player.jerseyNumber != null ? `#${player.jerseyNumber}` : null],
    ["Position", player.position ? titleCase(player.position) : null],
    ["Gender", player.gender ? titleCase(player.gender) : null],
    ["Joined", player.joinedAt ? formatDate(player.joinedAt) : null],
    ["E-mail", player.email],
    ["Phone", player.phone],
    ["Emergency contact", player.emergencyContact],
    ["Coaches", player.coaches?.map((c) => c.fullName).join(", ") || null],
  ];
  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader className="flex-row items-center gap-4">
          <Avatar
            name={player.fullName}
            photoUrl={player.photoUrl}
            fallback={player.jerseyNumber}
            className="h-16 w-16 text-2xl"
          />
          <div>
            <CardTitle className="text-2xl">{player.fullName}</CardTitle>
            <div className="mt-1">
              <PlayerStatusBadge status={player.status} />
            </div>
            {photoAction && <div className="mt-2">{photoAction}</div>}
          </div>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            {details.map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs uppercase tracking-wide text-muted-foreground">{k}</dt>
                <dd className="text-sm">{v ?? "—"}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <StatCard label="Matches" value={stats.matchesPlayed} />
        <StatCard
          label="Points played"
          value={stats.pointsPlayed}
          hint={`${stats.oPoints} O · ${stats.dPoints} D`}
        />
        <StatCard label="Goals" value={stats.goals} />
        <StatCard label="Assists" value={stats.assists} />
        <StatCard label="Blocks" value={stats.blocks} />
        <StatCard label="Hucks" value={stats.hucks} />
        <StatCard label="Skies" value={stats.skies} />
        <StatCard label="Catches" value={stats.catches} hint={`${stats.drops} drops`} />
        <StatCard label="Turnovers" value={stats.turnovers} />
        <StatCard
          label="Plus/minus"
          value={`${stats.goals + stats.assists + stats.blocks - stats.turnovers - stats.drops > 0 ? "+" : ""}${stats.goals + stats.assists + stats.blocks - stats.turnovers - stats.drops}`}
        />
      </div>
      <div>
        <h2 className="mb-3 text-lg font-semibold">Recent matches</h2>
        {stats.recent.length === 0 ? (
          <p className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
            No match statistics recorded yet.
          </p>
        ) : (
          <Table>
            <THead>
              <tr>
                <Th>Match</Th>
                <Th>Result</Th>
                <Th>Pts</Th>
                <Th>G</Th>
                <Th>A</Th>
                <Th>Blk</Th>
                <Th>Huck</Th>
                <Th>Sky</Th>
                <Th>Drop</Th>
                <Th>TO</Th>
              </tr>
            </THead>
            <tbody>
              {stats.recent.map((s) => (
                <Tr key={s.id}>
                  <Td>
                    <p className="font-medium">vs {s.match.opponentName}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(s.match.startsAt, tz)}
                    </p>
                  </Td>
                  <Td>
                    <ResultBadge us={s.match.ourScore} them={s.match.theirScore} />
                  </Td>
                  <Td>{s.pointsPlayed}</Td>
                  <Td>{s.goals}</Td>
                  <Td>{s.assists}</Td>
                  <Td>{s.blocks}</Td>
                  <Td>{s.hucks}</Td>
                  <Td>{s.skies}</Td>
                  <Td>{s.drops}</Td>
                  <Td>{s.turnovers}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </div>
    </div>
  );
}
