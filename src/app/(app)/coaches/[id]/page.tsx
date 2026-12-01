import { isOpenAccess } from "@/server/auth/mode";
import type { Metadata } from "next";
import { Trash2 } from "lucide-react";
import { AccountCard } from "@/components/people/account-card";
import { AssignPlayers } from "@/components/coaches/assign-players";
import { ListRow, Section } from "@/components/data/section";
import { ActionButton } from "@/components/forms/action-button";
import { ResourceForm } from "@/components/forms/resource-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requirePageActor } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { getTimezone, load } from "@/server/page";
import { getCoach } from "@/server/services/coaches";
import { listPlayers } from "@/server/services/players";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Coach" };

export default async function CoachPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePageActor();
  const [coach, tz] = await Promise.all([load(getCoach(actor, id)), getTimezone(actor.teamId)]);
  const canManage = can(actor.role, "coaches:manage");
  const roster = canManage ? (await load(listPlayers(actor, { pageSize: 100 }))).items : [];
  return (
    <>
      <PageHeader
        title={coach.fullName}
        description={coach.bio ?? undefined}
        actions={
          canManage && (
            <ActionButton
              variant="danger"
              method="DELETE"
              url={`/api/v1/coaches/${id}`}
              confirm={`Remove ${coach.fullName}?${coach.account !== "NONE" ? " Their login will also be deleted." : ""}`}
              successMessage="Coach removed"
              redirectTo="/coaches"
            >
              <Trash2 className="h-4 w-4" /> Remove
            </ActionButton>
          )
        }
      />
      {canManage && !isOpenAccess() && (
        <div className="mb-6">
          <AccountCard
            state={coach.account}
            email={coach.email}
            url={`/api/v1/coaches/${id}/account`}
            canManage
          />
        </div>
      )}
      <div className="mb-6 flex flex-wrap gap-1.5">
        {coach.responsibilities.map((r) => (
          <Badge key={r} tone="primary">
            {r}
          </Badge>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Section
          title="Upcoming sessions"
          isEmpty={!coach.trainings.length}
          empty="No upcoming sessions assigned."
        >
          {coach.trainings.map((t) => (
            <ListRow
              key={t.id}
              href={`/training/${t.id}`}
              title={t.title}
              meta={`${formatDateTime(t.startsAt, tz)} · ${t.location}`}
            />
          ))}
        </Section>
        {!canManage && actor.coachId === id && (
          <Section
            title="Assigned players"
            isEmpty={!coach.players.length}
            empty="No players assigned."
          >
            {coach.players.map((p) => (
              <ListRow
                key={p.id}
                href={`/players/${p.id}`}
                title={p.fullName}
                meta={p.jerseyNumber != null ? `#${p.jerseyNumber}` : undefined}
              />
            ))}
          </Section>
        )}
        {canManage && (
          <Card>
            <CardHeader>
              <CardTitle>Assigned players</CardTitle>
            </CardHeader>
            <CardContent>
              <AssignPlayers
                coachId={id}
                players={roster}
                assigned={coach.players.map((p) => p.id)}
              />
            </CardContent>
          </Card>
        )}
      </div>
      {canManage && (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>Edit coach</CardTitle>
          </CardHeader>
          <CardContent>
            <ResourceForm
              method="PATCH"
              action={`/api/v1/coaches/${id}`}
              submitLabel="Save changes"
              successMessage="Coach updated"
              fields={[
                {
                  name: "fullName",
                  label: "Full name",
                  required: true,
                  maxLength: 120,
                  defaultValue: coach.fullName,
                },
                {
                  name: "email",
                  label: "E-mail",
                  type: "email",
                  maxLength: 254,
                  defaultValue: coach.email,
                },
                { name: "phone", label: "Phone", maxLength: 32, defaultValue: coach.phone },
                {
                  name: "responsibilities",
                  label: "Responsibilities",
                  help: "Comma-separated",
                  defaultValue: coach.responsibilities.join(", "),
                },
                {
                  name: "bio",
                  label: "Bio",
                  type: "textarea",
                  maxLength: 2000,
                  defaultValue: coach.bio,
                },
              ]}
            />
          </CardContent>
        </Card>
      )}
    </>
  );
}
