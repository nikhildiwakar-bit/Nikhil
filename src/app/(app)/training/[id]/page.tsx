import type { Metadata } from "next";
import { Repeat, Trash2 } from "lucide-react";
import { RsvpButtons } from "@/components/training/rsvp-buttons";
import { AttendanceBadge } from "@/components/data/badges";
import { ActionButton } from "@/components/forms/action-button";
import { ResourceForm } from "@/components/forms/resource-form";
import { AttendanceForm } from "@/components/training/attendance-form";
import { trainingFields } from "@/components/training/training-fields";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requirePageActor } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { getTimezone, load } from "@/server/page";
import { listCoaches } from "@/server/services/coaches";
import { getAttendance, getTraining } from "@/server/services/training";
import { formatDateTime, formatTime } from "@/lib/format";

export const metadata: Metadata = { title: "Training session" };

export default async function TrainingDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePageActor();
  const [t, rows, tz] = await Promise.all([
    load(getTraining(actor, id)),
    load(getAttendance(actor, id)),
    getTimezone(actor.teamId),
  ]);
  const canManage = can(actor.role, "training:manage");
  const canMark = can(actor.role, "attendance:manage");
  const attendanceOpen = t.startsAt.getTime() <= Date.now() + 24 * 60 * 60 * 1000;
  const coaches = canManage ? await load(listCoaches(actor)) : [];
  const mine = rows.find((r) => r.id === actor.playerId);
  const rsvpOpen = !t.cancelled && t.startsAt.getTime() > Date.now();
  const going = rows.filter((r) => r.rsvp?.status === "GOING");
  const maybe = rows.filter((r) => r.rsvp?.status === "MAYBE");
  const out = rows.filter((r) => r.rsvp?.status === "NOT_GOING");
  const noReply = rows.filter((r) => !r.rsvp);
  return (
    <>
      <PageHeader
        title={t.title}
        description={`${formatDateTime(t.startsAt, tz)}–${formatTime(t.endsAt, tz)} · ${t.location}${t.coach ? ` · Coach: ${t.coach.fullName}` : ""}`}
        actions={
          canManage && (
            <>
              {t.seriesId && (
                <ActionButton
                  variant="outline"
                  method="DELETE"
                  url={`/api/v1/training/${id}?scope=series`}
                  confirm="Delete this session and every later session in this weekly series (with their attendance and RSVPs)?"
                  successMessage="Series sessions deleted"
                  redirectTo="/training"
                >
                  <Repeat className="h-4 w-4" /> Delete this & later
                </ActionButton>
              )}
              <ActionButton
                variant="danger"
                method="DELETE"
                url={`/api/v1/training/${id}`}
                confirm="Delete this session and its attendance records?"
                successMessage="Session deleted"
                redirectTo="/training"
              >
                <Trash2 className="h-4 w-4" /> Delete
              </ActionButton>
            </>
          )
        }
      />
      {t.cancelled && (
        <Badge tone="danger" className="mb-4">
          This session is cancelled
        </Badge>
      )}
      {t.notes && <Card className="mb-6 whitespace-pre-wrap p-5 text-sm">{t.notes}</Card>}

      {actor.playerId && rsvpOpen && (
        <Card className="mb-6 flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-medium">Are you coming?</p>
            <p className="text-sm text-muted-foreground">Tap again to clear your answer.</p>
          </div>
          <RsvpButtons trainingId={id} current={mine?.rsvp?.status ?? null} />
        </Card>
      )}

      {canMark && !t.cancelled && (
        <Card className="mb-6">
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle>RSVPs</CardTitle>
            <div className="flex gap-1.5">
              <Badge tone="success">{going.length} going</Badge>
              <Badge tone="warning">{maybe.length} maybe</Badge>
              <Badge tone="danger">{out.length} out</Badge>
              <Badge>{noReply.length} no reply</Badge>
            </div>
          </CardHeader>
          <CardContent className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            {(
              [
                ["Going", going],
                ["Maybe", maybe],
                ["Can't make it", out],
                ["No reply", noReply],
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
                        {p.rsvp?.note && (
                          <span className="text-muted-foreground"> · {p.rsvp.note}</span>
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

      {canMark ? (
        <Card>
          <CardHeader>
            <CardTitle>Attendance</CardTitle>
          </CardHeader>
          <CardContent>
            {attendanceOpen ? (
              <AttendanceForm trainingId={id} rows={rows} />
            ) : (
              <p className="text-sm text-muted-foreground">
                Attendance opens 24 hours before the session starts.
              </p>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card className="p-5">
          <p className="text-sm text-muted-foreground">Your attendance</p>
          <div className="mt-2">
            {mine?.attendance ? (
              <AttendanceBadge status={mine.attendance.status} />
            ) : (
              <span className="text-sm">Not recorded yet</span>
            )}
          </div>
        </Card>
      )}

      {canManage && (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>Edit session</CardTitle>
          </CardHeader>
          <CardContent>
            <ResourceForm
              fields={trainingFields(coaches, t)}
              method="PATCH"
              action={`/api/v1/training/${id}`}
              submitLabel="Save changes"
              successMessage="Session updated"
            />
          </CardContent>
        </Card>
      )}
    </>
  );
}
