import type { Metadata } from "next";
import { Trash2 } from "lucide-react";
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
  return (
    <>
      <PageHeader
        title={t.title}
        description={`${formatDateTime(t.startsAt, tz)}–${formatTime(t.endsAt, tz)} · ${t.location}${t.coach ? ` · Coach: ${t.coach.fullName}` : ""}`}
        actions={
          canManage && (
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
          )
        }
      />
      {t.cancelled && (
        <Badge tone="danger" className="mb-4">
          This session is cancelled
        </Badge>
      )}
      {t.notes && <Card className="mb-6 whitespace-pre-wrap p-5 text-sm">{t.notes}</Card>}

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
