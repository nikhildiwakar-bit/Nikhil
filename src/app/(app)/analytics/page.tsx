import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BarChart3 } from "lucide-react";
import { StatCard } from "@/components/data/stat-card";
import { Td, Th, THead, Table, Tr } from "@/components/data/table";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { requirePageActor } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { load } from "@/server/page";
import { teamStats } from "@/server/services/matches";

export const metadata: Metadata = { title: "Analytics" };

export default async function AnalyticsPage() {
  const actor = await requirePageActor();
  if (!can(actor.role, "stats:read:all")) redirect("/me");
  const { record, leaderboard } = await load(teamStats(actor));
  return (
    <>
      <PageHeader
        title="Analytics"
        description={
          actor.role === "COACH"
            ? "Team record and your players' statistics."
            : "Team record and player statistics."
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Played" value={record.played} />
        <StatCard
          label="Won – Lost"
          value={`${record.wins}–${record.losses}`}
          hint={record.draws ? `${record.draws} drawn` : undefined}
        />
        <StatCard
          label="Win rate"
          value={record.played ? `${Math.round((record.wins / record.played) * 100)}%` : "–"}
        />
        <StatCard
          label="Point diff"
          value={
            record.played
              ? `${record.pointsFor - record.pointsAgainst > 0 ? "+" : ""}${record.pointsFor - record.pointsAgainst}`
              : "–"
          }
          hint={`${record.pointsFor} for · ${record.pointsAgainst} against`}
        />
      </div>
      <h2 className="mb-3 text-lg font-semibold">Player leaderboard</h2>
      {leaderboard.length === 0 ? (
        <EmptyState
          icon={BarChart3}
          title="No stats yet"
          description="Stats appear once they're recorded on a match."
        />
      ) : (
        <Table>
          <THead>
            <tr>
              <Th>Player</Th>
              <Th>MP</Th>
              <Th>Goals</Th>
              <Th>Assists</Th>
              <Th>Blocks</Th>
              <Th>Catches</Th>
              <Th>TO</Th>
            </tr>
          </THead>
          <tbody>
            {leaderboard.map((l) => (
              <Tr key={l.player.id}>
                <Td>
                  <Link
                    href={`/players/${l.player.id}`}
                    className="font-medium hover:text-primary hover:underline"
                  >
                    {l.player.fullName}
                  </Link>
                </Td>
                <Td>{l.matches}</Td>
                <Td className="font-semibold">{l.goals}</Td>
                <Td className="font-semibold">{l.assists}</Td>
                <Td>{l.blocks}</Td>
                <Td>{l.catches}</Td>
                <Td>{l.turnovers}</Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
    </>
  );
}
