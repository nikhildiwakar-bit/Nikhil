import type { Metadata } from "next";
import Link from "next/link";
import { BarChart3, CalendarDays, Plus, Repeat } from "lucide-react";
import { RsvpButtons } from "@/components/training/rsvp-buttons";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { LinkButton } from "@/components/ui/link-button";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { requirePageActor } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { getTimezone, load } from "@/server/page";
import { listTrainings } from "@/server/services/training";
import { formatDateTime, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Training" };

export default async function TrainingPage({
  searchParams,
}: {
  searchParams: Promise<{ when?: string }>;
}) {
  const actor = await requirePageActor();
  const when = (await searchParams).when === "past" ? "past" : "upcoming";
  const [{ items }, tz] = await Promise.all([
    load(listTrainings(actor, { when, pageSize: 50 })),
    getTimezone(actor.teamId),
  ]);
  const canManage = can(actor.role, "training:manage");
  const canReport = can(actor.role, "attendance:read:all");
  return (
    <>
      <PageHeader
        title="Training"
        description={
          actor.playerId
            ? "Let your coach know if you\u2019re coming."
            : "Sessions, RSVPs and attendance."
        }
        actions={
          (canManage || canReport) && (
            <>
              {canReport && (
                <LinkButton
                  href="/training/report"
                  className="bg-muted text-foreground hover:bg-muted/70"
                >
                  <BarChart3 className="h-4 w-4" /> Attendance report
                </LinkButton>
              )}
              {canManage && (
                <LinkButton href="/training/new">
                  <Plus className="h-4 w-4" /> New session
                </LinkButton>
              )}
            </>
          )
        }
      />
      <nav aria-label="Filter sessions" className="mb-4 inline-flex rounded-md border p-1">
        {(["upcoming", "past"] as const).map((w) => (
          <Link
            key={w}
            href={`/training?when=${w}`}
            aria-current={when === w ? "page" : undefined}
            className={cn(
              "rounded px-4 py-1.5 text-sm font-medium capitalize",
              when === w
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {w}
          </Link>
        ))}
      </nav>
      {items.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title={when === "upcoming" ? "No upcoming sessions" : "No past sessions"}
          description={
            canManage && when === "upcoming" ? "Schedule a session to notify the team." : undefined
          }
        />
      ) : (
        <Card className="divide-y p-0">
          {items.map((t) => {
            const open = !t.cancelled && t.startsAt.getTime() > Date.now();
            return (
              <div
                key={t.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <Link href={`/training/${t.id}`} className="group min-w-0">
                  <p className="truncate font-medium group-hover:text-primary group-hover:underline">
                    {t.title}
                    {t.seriesId && (
                      <Repeat
                        className="ml-1.5 inline h-3.5 w-3.5 text-muted-foreground"
                        aria-label="Weekly series"
                      />
                    )}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {formatDateTime(t.startsAt, tz)}–{formatTime(t.endsAt, tz)} · {t.location}
                    {t.coach ? ` · ${t.coach.fullName}` : ""}
                  </p>
                </Link>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {t.cancelled ? (
                    <Badge tone="danger">Cancelled</Badge>
                  ) : when === "past" ? (
                    <Badge>{t._count.attendance} marked</Badge>
                  ) : actor.playerId && open ? (
                    <RsvpButtons trainingId={t.id} current={t.myRsvp} size="sm" />
                  ) : (
                    <>
                      <Badge tone="success">{t.rsvpCounts.GOING} going</Badge>
                      <Badge tone="warning">{t.rsvpCounts.MAYBE} maybe</Badge>
                      <Badge tone="danger">{t.rsvpCounts.NOT_GOING} out</Badge>
                    </>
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
