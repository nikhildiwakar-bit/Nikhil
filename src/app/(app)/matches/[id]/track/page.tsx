import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { StatTracker } from "@/components/matches/stat-tracker";
import { PageHeader } from "@/components/ui/page-header";
import { requirePageActor } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { load } from "@/server/page";
import { listPlayers } from "@/server/services/players";
import { getSettings } from "@/server/services/settings";
import { trackerState } from "@/server/services/tracker";

export const metadata: Metadata = { title: "Track stats" };

export default async function TrackPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePageActor();
  if (!can(actor.role, "stats:manage")) redirect(`/matches/${id}`);
  const [state, players, settings] = await Promise.all([
    load(trackerState(actor, id)),
    load(listPlayers(actor, { pageSize: 100, status: "ACTIVE" })),
    getSettings(actor),
  ]);
  return (
    <>
      <PageHeader
        title={`vs ${state.match.opponentName}`}
        description="Live stat tracker. Every tap is saved instantly."
        actions={
          <Link
            href={`/matches/${id}`}
            className="inline-flex h-10 items-center rounded-md border px-4 text-sm font-medium hover:bg-muted"
          >
            Back to match
          </Link>
        }
      />
      <StatTracker
        matchId={id}
        teamName={settings.teamName}
        players={players.items.map((p) => ({
          id: p.id,
          fullName: p.fullName,
          jerseyNumber: p.jerseyNumber,
        }))}
        initial={JSON.parse(JSON.stringify(state))}
      />
    </>
  );
}
