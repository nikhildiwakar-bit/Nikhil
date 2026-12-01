import { isOpenAccess } from "@/server/auth/mode";
import type { Metadata } from "next";
import { Trash2 } from "lucide-react";
import { ActionButton } from "@/components/forms/action-button";
import { ResourceForm } from "@/components/forms/resource-form";
import { PhotoUpload } from "@/components/uploads/photo-upload";
import { uploadsEnabled } from "@/server/services/uploads";
import { AccountCard } from "@/components/people/account-card";
import { PlayerProfile } from "@/components/players/player-profile";
import { playerFields } from "@/components/players/player-fields";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requirePageActor } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { getTimezone, load } from "@/server/page";
import { getPlayer, getPlayerStats } from "@/server/services/players";

export const metadata: Metadata = { title: "Player" };

export default async function PlayerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePageActor();
  const [player, stats, tz] = await Promise.all([
    load(getPlayer(actor, id)),
    load(getPlayerStats(actor, id)),
    getTimezone(actor.teamId),
  ]);
  const canManage = can(actor.role, "players:manage");
  return (
    <>
      <PageHeader
        title={player.fullName}
        actions={
          canManage && (
            <ActionButton
              variant="danger"
              method="DELETE"
              url={`/api/v1/players/${id}`}
              confirm={`Delete ${player.fullName}? Their stats and attendance will also be removed.`}
              successMessage="Player deleted"
              redirectTo="/players"
            >
              <Trash2 className="h-4 w-4" /> Delete
            </ActionButton>
          )
        }
      />
      {canManage && !isOpenAccess() && (
        <div className="mb-6">
          <AccountCard
            state={player.account}
            email={player.email}
            url={`/api/v1/players/${id}/account`}
            canManage
          />
        </div>
      )}
      <PlayerProfile
        player={player}
        stats={stats}
        tz={tz}
        photoAction={
          canManage && uploadsEnabled() ? <PhotoUpload playerId={id} self={false} /> : undefined
        }
      />
      {canManage && (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>Edit player</CardTitle>
          </CardHeader>
          <CardContent>
            <ResourceForm
              fields={playerFields(player)}
              method="PATCH"
              action={`/api/v1/players/${id}`}
              submitLabel="Save changes"
              successMessage="Player updated"
            />
          </CardContent>
        </Card>
      )}
    </>
  );
}
