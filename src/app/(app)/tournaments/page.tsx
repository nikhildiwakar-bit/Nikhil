import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Trophy } from "lucide-react";
import { Card } from "@/components/ui/card";
import { LinkButton } from "@/components/ui/link-button";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { requirePageActor } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { load } from "@/server/page";
import { listTournaments } from "@/server/services/tournaments";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Tournaments" };

export default async function TournamentsPage() {
  const actor = await requirePageActor();
  const { items } = await load(listTournaments(actor, { pageSize: 100 }));
  const today = new Date(new Date().toISOString().slice(0, 10));
  const groups = [
    ["Upcoming & current", items.filter((t) => t.endDate >= today).reverse()],
    ["Past", items.filter((t) => t.endDate < today)],
  ] as const;
  const canManage = can(actor.role, "tournaments:manage");
  return (
    <>
      <PageHeader
        title="Tournaments"
        description="Events, entrants and fixtures."
        actions={
          canManage && (
            <LinkButton href="/tournaments/new">
              <Plus className="h-4 w-4" /> New tournament
            </LinkButton>
          )
        }
      />
      {items.length === 0 ? (
        <EmptyState icon={Trophy} title="No tournaments yet" />
      ) : (
        <div className="flex flex-col gap-8">
          {groups.map(([label, list]) =>
            list.length ? (
              <section key={label}>
                <h2 className="mb-3 text-lg font-semibold">{label}</h2>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {list.map((t) => (
                    <Link key={t.id} href={`/tournaments/${t.id}`} className="group">
                      <Card className="h-full p-5 transition-colors group-hover:border-primary/50">
                        <Trophy className="mb-3 h-6 w-6 text-primary" />
                        <p className="font-display text-xl font-bold">{t.name}</p>
                        <p className="text-sm text-muted-foreground">
                          {formatDate(t.startDate)} – {formatDate(t.endDate)}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {t.location}
                          {t.organizer ? ` · ${t.organizer}` : ""}
                        </p>
                        <p className="mt-3 text-xs text-muted-foreground">
                          {t._count.entrants} teams · {t._count.matches} matches
                        </p>
                      </Card>
                    </Link>
                  ))}
                </div>
              </section>
            ) : null,
          )}
        </div>
      )}
    </>
  );
}
