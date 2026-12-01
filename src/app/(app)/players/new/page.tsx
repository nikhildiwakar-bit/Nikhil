import { isOpenAccess } from "@/server/auth/mode";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ResourceForm } from "@/components/forms/resource-form";
import { playerFields } from "@/components/players/player-fields";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requirePageActor } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";

export const metadata: Metadata = { title: "Add player" };

export default async function NewPlayerPage() {
  const actor = await requirePageActor();
  if (!can(actor.role, "players:manage")) redirect("/forbidden");
  return (
    <>
      <PageHeader title="Add player" />
      <Card>
        <CardContent className="pt-5">
          <ResourceForm
            fields={playerFields(null, { allowAccount: !isOpenAccess() })}
            method="POST"
            action="/api/v1/players"
            submitLabel="Add player"
            successMessage="Player added"
            redirectTo="/players/:id"
          />
        </CardContent>
      </Card>
    </>
  );
}
