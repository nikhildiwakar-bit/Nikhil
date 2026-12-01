import type { Metadata } from "next";
import { UserCircle } from "lucide-react";
import { ResourceForm } from "@/components/forms/resource-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import Link from "next/link";
import { AttendanceBadge } from "@/components/data/badges";
import { Badge } from "@/components/ui/badge";
import { myAttendance } from "@/server/services/training";
import { formatDateTime } from "@/lib/format";
import { PhotoUpload } from "@/components/uploads/photo-upload";
import { uploadsEnabled } from "@/server/services/uploads";
import { PlayerProfile } from "@/components/players/player-profile";
import { EmptyState } from "@/components/ui/states";
import { PageHeader } from "@/components/ui/page-header";
import { requirePageActor } from "@/server/auth/current-user";
import { getTimezone, load } from "@/server/page";
import { getPlayer, getPlayerStats } from "@/server/services/players";

export const metadata: Metadata = { title: "My profile" };

export default async function MePage() {
  const actor = await requirePageActor();
  if (!actor.playerId) {
    return (
      <>
        <PageHeader title="My profile" />
        <EmptyState
          icon={UserCircle}
          title="No player profile linked"
          description="Your account isn't linked to a player profile. Ask a team admin to link it."
        />
      </>
    );
  }
  const [player, stats, tz] = await Promise.all([
    load(getPlayer(actor, actor.playerId)),
    load(getPlayerStats(actor, actor.playerId)),
    getTimezone(actor.teamId),
  ]);
  const history = await myAttendance(actor);
  const attended = history.filter((h) => h.status === "PRESENT" || h.status === "LATE").length;
  const myRate = history.length ? Math.round((attended / history.length) * 100) : null;
  return (
    <>
      <PageHeader title="My profile" description="Your details and match statistics." />
      <PlayerProfile
        player={player}
        stats={stats}
        tz={tz}
        photoAction={uploadsEnabled() ? <PhotoUpload playerId={player.id} self /> : undefined}
      />
      <Card className="mt-6">
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle>My training attendance</CardTitle>
          {myRate != null && (
            <Badge tone={myRate >= 75 ? "success" : myRate >= 50 ? "warning" : "danger"}>
              {myRate}% attended
            </Badge>
          )}
        </CardHeader>
        <CardContent>
          {history.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">
              No attendance recorded yet.
            </p>
          ) : (
            <ul className="divide-y">
              {history.map((h) => (
                <li
                  key={h.training.id}
                  className="flex items-center justify-between gap-3 py-2 text-sm"
                >
                  <Link
                    href={`/training/${h.training.id}`}
                    className="min-w-0 truncate hover:text-primary hover:underline"
                  >
                    {h.training.title}{" "}
                    <span className="text-muted-foreground">
                      · {formatDateTime(h.training.startsAt, tz)}
                    </span>
                  </Link>
                  <AttendanceBadge status={h.status} />
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card className="mt-6">
        <CardHeader>
          <CardTitle>My contact details</CardTitle>
          <p className="text-sm text-muted-foreground">
            Visible to team admins and your coaches. Name, jersey and position are managed by your
            team admin.
          </p>
        </CardHeader>
        <CardContent>
          <ResourceForm
            method="PATCH"
            action="/api/v1/me/profile"
            submitLabel="Save details"
            successMessage="Your details were updated"
            fields={[
              { name: "phone", label: "Phone", maxLength: 32, defaultValue: player.phone },
              {
                name: "email",
                label: "Contact e-mail",
                type: "email",
                maxLength: 254,
                defaultValue: player.email,
                help: "Your sign-in e-mail doesn't change.",
              },
              {
                name: "emergencyContact",
                label: "Emergency contact",
                maxLength: 200,
                defaultValue: player.emergencyContact,
                wide: true,
                placeholder: "Name, relation, phone",
              },
            ]}
          />
        </CardContent>
      </Card>
    </>
  );
}
