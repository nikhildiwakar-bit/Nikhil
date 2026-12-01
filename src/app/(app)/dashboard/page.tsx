import type { Metadata } from "next";
import { CalendarCheck, Disc3, Trophy, Users } from "lucide-react";
import { StatCard } from "@/components/data/stat-card";
import { ListRow, Section } from "@/components/data/section";
import { ResultBadge } from "@/components/data/badges";
import { Badge } from "@/components/ui/badge";
import { requirePageActor } from "@/server/auth/current-user";
import { getTimezone, load } from "@/server/page";
import { getDashboard } from "@/server/services/dashboard";
import { formatDateTime } from "@/lib/format";
import { FieldGraphic } from "@/components/brand/field-graphic";
import { getSettings } from "@/server/services/settings";
import { listCoaches } from "@/server/services/coaches";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const actor = await requirePageActor();
  const [d, tz] = await Promise.all([load(getDashboard(actor)), getTimezone(actor.teamId)]);
  const wins = d.recentResults.filter((m) => (m.ourScore ?? 0) > (m.theirScore ?? 0)).length;
  const [settings, coaches] = await Promise.all([getSettings(actor), load(listCoaches(actor))]);
  const coachNames = coaches.map((c) => c.fullName).join(", ");
  // The opponent painted in the far end zone: the next (or live) match.
  const opponent = d.upcomingMatches[0]?.opponentName ?? "Opponent TBD";

  return (
    <>
      <section className="mb-6" aria-label="Team overview">
        <div className="turf relative overflow-hidden rounded-2xl">
          <div className="relative aspect-[5/2] w-full">
            <FieldGraphic home={settings.teamName} away={opponent} className="absolute inset-0" />
          </div>
        </div>
        <p className="mt-3 px-1 text-sm text-muted-foreground">
          <span className="font-semibold text-foreground">
            {d.playerLabel ? `${d.activePlayers} active players` : "Your team at a glance"}
          </span>
          {coachNames ? ` · Coach ${coachNames}` : ""}
        </p>
      </section>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {d.playerLabel ? (
          <StatCard
            label={d.playerLabel}
            value={d.totalPlayers}
            hint={`${d.activePlayers} active`}
            icon={Users}
          />
        ) : (
          <StatCard
            label="My matches"
            value={d.myStats?.matches ?? 0}
            hint={
              d.myStats
                ? `${d.myStats.goals} goals · ${d.myStats.assists} assists`
                : "No player profile linked"
            }
            icon={Users}
          />
        )}
        <StatCard
          label="Upcoming matches"
          value={d.upcomingMatches.length}
          hint={
            d.upcomingMatches[0]
              ? `Next: vs ${d.upcomingMatches[0].opponentName}`
              : "None scheduled"
          }
          icon={Disc3}
        />
        <StatCard
          label="Recent form"
          value={d.recentResults.length ? `${wins}–${d.recentResults.length - wins}` : "–"}
          hint={
            d.recentResults.length ? `Last ${d.recentResults.length} results` : "No results yet"
          }
          icon={Trophy}
        />
        <StatCard
          label={actor.role === "PLAYER" ? "My attendance (30d)" : "Attendance (30d)"}
          value={d.attendance.rate != null ? `${d.attendance.rate}%` : "–"}
          hint={
            d.attendance.total
              ? `${d.attendance.attended} of ${d.attendance.total} check-ins`
              : "No attendance recorded"
          }
          icon={CalendarCheck}
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Section
          title="Upcoming training"
          href="/training"
          isEmpty={!d.upcomingTraining.length}
          empty="No training scheduled."
        >
          {d.upcomingTraining.map((t) => (
            <ListRow
              key={t.id}
              href={`/training/${t.id}`}
              title={t.title}
              meta={`${formatDateTime(t.startsAt, tz)} · ${t.location}`}
              right={t.coach && <Badge>{t.coach.fullName}</Badge>}
            />
          ))}
        </Section>
        <Section
          title="Upcoming matches"
          href="/matches"
          isEmpty={!d.upcomingMatches.length}
          empty="No upcoming matches."
        >
          {d.upcomingMatches.map((m) => (
            <ListRow
              key={m.id}
              href={`/matches/${m.id}`}
              title={`vs ${m.opponentName}`}
              meta={`${formatDateTime(m.startsAt, tz)} · ${m.location}`}
              right={m.round && <Badge>{m.round}</Badge>}
            />
          ))}
        </Section>
        <Section
          title="Recent results"
          href="/matches"
          isEmpty={!d.recentResults.length}
          empty="No completed matches yet."
        >
          {d.recentResults.map((m) => (
            <ListRow
              key={m.id}
              href={`/matches/${m.id}`}
              title={`vs ${m.opponentName}`}
              meta={formatDateTime(m.startsAt, tz)}
              right={<ResultBadge us={m.ourScore} them={m.theirScore} />}
            />
          ))}
        </Section>
        <Section
          title="Announcements"
          href="/announcements"
          isEmpty={!d.announcements.length}
          empty="No announcements yet."
        >
          {d.announcements.map((a) => (
            <ListRow
              key={a.id}
              href={`/announcements#${a.id}`}
              title={a.title}
              meta={a.body}
              right={a.pinned && <Badge tone="primary">Pinned</Badge>}
            />
          ))}
        </Section>
      </div>
    </>
  );
}
