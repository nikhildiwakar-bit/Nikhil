import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ResourceForm } from "@/components/forms/resource-form";
import { matchFields } from "@/components/matches/match-fields";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requirePageActor } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { load } from "@/server/page";
import { listTournaments } from "@/server/services/tournaments";

export const metadata: Metadata = { title: "New match" };

export default async function NewMatchPage({
  searchParams,
}: {
  searchParams: Promise<{ tournamentId?: string }>;
}) {
  const actor = await requirePageActor();
  if (!can(actor.role, "matches:manage")) redirect("/forbidden");
  const { items } = await load(listTournaments(actor, { pageSize: 100 }));
  return (
    <>
      <PageHeader title="New match" description="The team is notified when you save." />
      <Card>
        <CardContent className="pt-5">
          <ResourceForm
            fields={matchFields(items, null, { tournamentId: (await searchParams).tournamentId })}
            method="POST"
            action="/api/v1/matches"
            submitLabel="Create match"
            successMessage="Match created"
            redirectTo="/matches/:id"
          />
        </CardContent>
      </Card>
    </>
  );
}
