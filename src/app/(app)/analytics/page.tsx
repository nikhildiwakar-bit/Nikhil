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
import { getTimezone, load } from "@/server/page";
import { teamStats } from "@/server/services/matches";
import { attendanceTrend, resultsTrend } from "@/server/services/analytics";
import { AttendanceTrendChart, ContributorsChart, MarginChart } from "@/components/charts/charts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "Analytics" };

export default async function AnalyticsPage() {
  const actor = await requirePageActor();
  if (!can(actor.role, "stats:read:all")) redirect("/me");
  const [{ record, leaderboard }, results, trend, tz] = await Promise.all([
    load(teamStats(actor)),
    load(resultsTrend(actor)),
    load(attendanceTrend(actor)),
    getTimezone(actor.teamId),
  ]);
  const short = (d: Date) =>
    new Intl.DateTimeFormat("en-IN", { timeZone: tz, day: "numeric", month: "short" }).format(d);
  const top = leaderboard.slice(0, 10);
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
      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>
              {results.length
                ? `Won ${results.filter((m) => m.margin > 0).length} of the last ${results.length}`
                : "Results"}
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              Point margin per completed match, oldest first.
            </p>
          </CardHeader>
          <CardContent>
            {results.length ? (
              <MarginChart
                rows={results.map((m) => ({
                  id: m.id,
                  label: `vs ${m.opponentName}`,
                  sub: `${short(m.startsAt)}${m.round ? ` · ${m.round}` : ""}`,
                  margin: m.margin,
                  score: `${m.ourScore}–${m.theirScore}`,
                }))}
              />
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No completed matches yet.
              </p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              {top[0]
                ? `${top[0].player.fullName} leads with ${top[0].goals + top[0].assists}`
                : "Top contributors"}
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              Goals + assists, top {top.length || 10}.
            </p>
          </CardHeader>
          <CardContent>
            {top.length ? (
              <ContributorsChart
                rows={top.map((l) => ({
                  id: l.player.id,
                  name: l.player.fullName,
                  goals: l.goals,
                  assists: l.assists,
                }))}
              />
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No stats recorded yet.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
      <Card className="mb-6">
        <CardHeader>
          <CardTitle>Training attendance, last 12 weeks</CardTitle>
          <p className="text-sm text-muted-foreground">
            Share of marked players who were present or late, by week (starting Monday).
          </p>
        </CardHeader>
        <CardContent>
          {trend.some((w) => w.marked) ? (
            <AttendanceTrendChart
              points={trend.map((w) => ({
                label: short(w.week),
                rate: w.rate,
                detail: `${w.attended}/${w.marked}`,
              }))}
            />
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No attendance recorded in the last 12 weeks.
            </p>
          )}
        </CardContent>
      </Card>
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
