import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, Plus } from "lucide-react";
import { ListRow } from "@/components/data/section";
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
  return (
    <>
      <PageHeader
        title="Training"
        description="Sessions, locations and attendance."
        actions={
          canManage && (
            <LinkButton href="/training/new">
              <Plus className="h-4 w-4" /> New session
            </LinkButton>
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
        <Card className="p-2">
          {items.map((t) => (
            <ListRow
              key={t.id}
              href={`/training/${t.id}`}
              title={t.title}
              meta={`${formatDateTime(t.startsAt, tz)}–${formatTime(t.endsAt, tz)} · ${t.location}${t.coach ? ` · ${t.coach.fullName}` : ""}`}
              right={
                t.cancelled ? (
                  <Badge tone="danger">Cancelled</Badge>
                ) : when === "past" ? (
                  <Badge>{t._count.attendance} marked</Badge>
                ) : null
              }
            />
          ))}
        </Card>
      )}
    </>
  );
}
