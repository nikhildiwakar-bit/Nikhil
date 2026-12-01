import type { Metadata } from "next";
import { Plus, Trash2, X } from "lucide-react";
import { MatchStatusBadge, ResultBadge } from "@/components/data/badges";
import { ListRow, Section } from "@/components/data/section";
import { ActionButton } from "@/components/forms/action-button";
import { ResourceForm } from "@/components/forms/resource-form";
import { tournamentFields } from "@/components/matches/tournament-fields";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LinkButton } from "@/components/ui/link-button";
import { PageHeader } from "@/components/ui/page-header";
import { requirePageActor } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { getTimezone, load } from "@/server/page";
import { getTournament } from "@/server/services/tournaments";
import { formatDate, formatTime } from "@/lib/format";

export const metadata: Metadata = { title: "Tournament" };

export default async function TournamentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePageActor();
  const [t, tz] = await Promise.all([load(getTournament(actor, id)), getTimezone(actor.teamId)]);
  const canManage = can(actor.role, "tournaments:manage");
  // Fixtures grouped by day in the team's time zone.
  const days = Object.entries(
    t.matches.reduce<Record<string, typeof t.matches>>((acc, m) => {
      const key = new Intl.DateTimeFormat("en-IN", {
        timeZone: tz,
        weekday: "long",
        day: "numeric",
        month: "short",
      }).format(m.startsAt);
      (acc[key] ??= []).push(m);
      return acc;
    }, {}),
  );
  const completed = t.matches.filter(
    (m) => m.status === "COMPLETED" && m.ourScore != null && m.theirScore != null,
  );
  const wins = completed.filter((m) => m.ourScore! > m.theirScore!).length;
  return (
    <>
      <PageHeader
        title={t.name}
        description={`${formatDate(t.startDate)} – ${formatDate(t.endDate)} · ${t.location}${t.organizer ? ` · ${t.organizer}` : ""}`}
        actions={
          canManage && (
            <>
              <LinkButton
                href={`/matches/new?tournamentId=${id}`}
                className="bg-muted text-foreground hover:bg-muted/70"
              >
                <Plus className="h-4 w-4" /> Fixture
              </LinkButton>
              <ActionButton
                variant="danger"
                method="DELETE"
                url={`/api/v1/tournaments/${id}`}
                confirm="Delete this tournament? Its matches will be kept but unlinked."
                successMessage="Tournament deleted"
                redirectTo="/tournaments"
              >
                <Trash2 className="h-4 w-4" /> Delete
              </ActionButton>
            </>
          )
        }
      />
      {completed.length > 0 && (
        <p className="mb-4 text-sm">
          Record:{" "}
          <span className="font-semibold">
            {wins}W – {completed.length - wins}L
          </span>
        </p>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <Section
          title="Fixtures & results"
          isEmpty={!t.matches.length}
          empty="No fixtures added yet."
        >
          {days.map(([day, list]) => (
            <div key={day} className="mb-3 last:mb-0">
              <p className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {day}
              </p>
              {list.map((m) => (
                <ListRow
                  key={m.id}
                  href={`/matches/${m.id}`}
                  title={`vs ${m.opponentName}`}
                  meta={`${formatTime(m.startsAt, tz)}${m.round ? ` · ${m.round}` : ""}`}
                  right={
                    m.status === "COMPLETED" ? (
                      <ResultBadge us={m.ourScore} them={m.theirScore} />
                    ) : (
                      <MatchStatusBadge status={m.status} />
                    )
                  }
                />
              ))}
            </div>
          ))}
        </Section>
        <Card>
          <CardHeader>
            <CardTitle>Participating teams</CardTitle>
          </CardHeader>
          <CardContent>
            {t.entrants.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">No teams listed.</p>
            ) : (
              <ul className="mb-4 divide-y">
                {t.entrants.map((e) => (
                  <li key={e.id} className="flex items-center justify-between py-2 text-sm">
                    <span className="font-medium">
                      {e.name}{" "}
                      {e.isOwnTeam && (
                        <Badge tone="primary" className="ml-1">
                          Us
                        </Badge>
                      )}
                    </span>
                    <span className="flex items-center gap-2">
                      {e.pool && <Badge>Pool {e.pool}</Badge>}
                      {canManage && (
                        <ActionButton
                          variant="ghost"
                          size="icon"
                          method="DELETE"
                          url={`/api/v1/tournaments/${id}/entrants/${e.id}`}
                          successMessage="Team removed"
                          aria-label={`Remove ${e.name}`}
                        >
                          <X className="h-4 w-4" />
                        </ActionButton>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {canManage && (
              <ResourceForm
                method="POST"
                action={`/api/v1/tournaments/${id}/entrants`}
                submitLabel="Add team"
                successMessage="Team added"
                resetOnSuccess
                fields={[
                  { name: "name", label: "Team name", required: true, maxLength: 120 },
                  { name: "pool", label: "Pool", maxLength: 40 },
                  { name: "isOwnTeam", label: "This is our team", type: "checkbox" },
                ]}
              />
            )}
          </CardContent>
        </Card>
      </div>
      {canManage && (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>Edit tournament</CardTitle>
          </CardHeader>
          <CardContent>
            <ResourceForm
              fields={tournamentFields(t)}
              method="PATCH"
              action={`/api/v1/tournaments/${id}`}
              submitLabel="Save changes"
              successMessage="Tournament updated"
            />
          </CardContent>
        </Card>
      )}
    </>
  );
}
