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
import Link from "next/link";
import { brand } from "@/config/brand";
import { FieldGraphic } from "@/components/brand/field-graphic";
import { getSettings } from "@/server/services/settings";
import { listCoaches } from "@/server/services/coaches";
import { teamStats } from "@/server/services/matches";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const actor = await requirePageActor();
  const [d, tz] = await Promise.all([load(getDashboard(actor)), getTimezone(actor.teamId)]);
  const wins = d.recentResults.filter((m) => (m.ourScore ?? 0) > (m.theirScore ?? 0)).length;
  const [settings, coaches, { record }] = await Promise.all([
    getSettings(actor),
    load(listCoaches(actor)),
    load(teamStats(actor)),
  ]);
  const coachNames = coaches.map((c) => c.fullName).join(", ");
  const logo = settings.logoUrl ?? brand.logoSrc;
  const today = new Intl.DateTimeFormat("en-IN", {
    timeZone: tz,
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());
  // The very next thing on the calendar: a match or a training session.
  const candidates = [
    ...d.upcomingMatches.slice(0, 1).map((m) => ({
      kind: m.status === "LIVE" ? "Live now" : "Next match",
      title: `vs ${m.opponentName}`,
      at: m.startsAt,
      where: m.location,
      href: `/matches/${m.id}`,
    })),
    ...d.upcomingTraining.slice(0, 1).map((t) => ({
      kind: "Next training",
      title: t.title,
      at: t.startsAt,
      where: t.location,
      href: `/training/${t.id}`,
    })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
  const next = candidates[0];

  return (
    <>
      <section
        className="turf relative mb-6 overflow-hidden rounded-2xl"
        aria-label="Team overview"
      >
        {/* Full field on wider screens; on phones it would run behind the text. */}
        <FieldGraphic className="absolute inset-0 hidden opacity-90 sm:block" />
        <div
          className="endzone-stripes absolute inset-y-0 right-0 w-16 opacity-10 sm:hidden"
          aria-hidden
        />
        <div className="relative grid gap-6 p-6 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:items-end">
          <div className="min-w-0">
            <p className="text-sm font-medium text-white/70">{today}</p>
            <h1 className="mt-2">
              {logo ? (
                // eslint-disable-next-line @next/next/no-img-element -- team logo (static or set in Settings)
                <img src={logo} alt={settings.teamName} className="h-14 w-auto sm:h-20" />
              ) : (
                <span className="font-display text-5xl font-extrabold uppercase italic leading-[0.9] tracking-tight sm:text-6xl">
                  {settings.teamName}
                </span>
              )}
            </h1>
            <p className="mt-3 max-w-md text-white/75">
              {d.playerLabel ? `${d.activePlayers} active players` : "Your team at a glance"}
              {coachNames ? ` · Coach ${coachNames}` : ""}
            </p>
            {record.played > 0 && (
              <div className="mt-5 flex flex-wrap gap-2">
                <span className="rounded-full bg-white/10 px-3 py-1 text-sm font-semibold backdrop-blur">
                  {record.wins}W – {record.losses}L
                </span>
                <span className="rounded-full bg-white/10 px-3 py-1 text-sm backdrop-blur">
                  {record.pointsFor - record.pointsAgainst >= 0 ? "+" : ""}
                  {record.pointsFor - record.pointsAgainst} point diff
                </span>
              </div>
            )}
          </div>
          <Link
            href={next ? next.href : "/matches"}
            className="group rounded-xl border border-white/15 bg-black/25 p-5 backdrop-blur transition-colors hover:bg-black/35"
          >
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">
              {next ? next.kind : "Next up"}
            </p>
            {next ? (
              <>
                <p className="mt-1 truncate font-display text-2xl font-bold italic">{next.title}</p>
                <p className="mt-1 text-sm text-white/75">{formatDateTime(next.at, tz)}</p>
                <p className="truncate text-sm text-white/60">{next.where}</p>
              </>
            ) : (
              <>
                <p className="mt-1 font-display text-2xl font-bold italic">Nothing scheduled</p>
                <p className="mt-1 text-sm text-white/70">
                  Add a match or training session to get the team moving.
                </p>
              </>
            )}
            <p className="mt-3 text-sm font-medium text-white group-hover:underline">
              {next ? "Open →" : "Go to matches →"}
            </p>
          </Link>
        </div>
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
