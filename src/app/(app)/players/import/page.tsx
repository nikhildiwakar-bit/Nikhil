import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { RosterImport } from "@/components/players/roster-import";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requirePageActor } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "Import players" };

export default async function ImportPlayersPage() {
  const actor = await requirePageActor();
  if (!can(actor.role, "players:manage")) redirect("/forbidden");
  const existing = await db.player.findMany({
    where: { teamId: actor.teamId, jerseyNumber: { not: null } },
    select: { jerseyNumber: true },
  });
  return (
    <>
      <PageHeader
        title="Import players"
        description="Add many players at once. Nothing is saved until every row is valid."
      />
      <Card>
        <CardContent className="pt-5">
          <RosterImport existingJerseys={existing.map((p) => p.jerseyNumber!)} />
        </CardContent>
      </Card>
    </>
  );
}
