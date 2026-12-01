import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ResourceForm } from "@/components/forms/resource-form";
import { tournamentFields } from "@/components/matches/tournament-fields";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requirePageActor } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";

export const metadata: Metadata = { title: "New tournament" };

export default async function NewTournamentPage() {
  const actor = await requirePageActor();
  if (!can(actor.role, "tournaments:manage")) redirect("/forbidden");
  return (
    <>
      <PageHeader title="New tournament" />
      <Card>
        <CardContent className="pt-5">
          <ResourceForm
            fields={tournamentFields()}
            method="POST"
            action="/api/v1/tournaments"
            submitLabel="Create tournament"
            successMessage="Tournament created"
            redirectTo="/tournaments/:id"
          />
        </CardContent>
      </Card>
    </>
  );
}
