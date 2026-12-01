import { isOpenAccess } from "@/server/auth/mode";
import type { Metadata } from "next";
import Link from "next/link";
import { Plus, UserCog } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { LinkButton } from "@/components/ui/link-button";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { requirePageActor } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { load } from "@/server/page";
import { listCoaches } from "@/server/services/coaches";

export const metadata: Metadata = { title: "Coaches" };

export default async function CoachesPage() {
  const actor = await requirePageActor();
  const coaches = await load(listCoaches(actor));
  const canManage = can(actor.role, "coaches:manage");
  const open = isOpenAccess();
  return (
    <>
      <PageHeader
        title="Coaches"
        description="Coaching staff and their responsibilities."
        actions={
          canManage && (
            <LinkButton href="/coaches/new">
              <Plus className="h-4 w-4" /> Add coach
            </LinkButton>
          )
        }
      />
      {coaches.length === 0 ? (
        <EmptyState
          icon={UserCog}
          title="No coaches yet"
          description={
            canManage ? "Add a coach. They'll get an e-mail invite to sign in." : undefined
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {coaches.map((c) => (
            <Link key={c.id} href={`/coaches/${c.id}`} className="group">
              <Card className="h-full p-5 transition-colors group-hover:border-primary/50">
                <p className="font-display text-xl font-bold">{c.fullName}</p>
                {c.email && <p className="text-sm text-muted-foreground">{c.email}</p>}
                {!open && c.account === "NONE" && <Badge className="mt-2">No login</Badge>}
                {!open && c.account === "INVITED" && (
                  <Badge tone="warning" className="mt-2">
                    Invite pending
                  </Badge>
                )}
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {c.responsibilities.length ? (
                    c.responsibilities.map((r) => (
                      <Badge key={r} tone="primary">
                        {r}
                      </Badge>
                    ))
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      No responsibilities listed
                    </span>
                  )}
                </div>
                <p className="mt-4 text-xs text-muted-foreground">
                  {c._count.players} assigned players · {c._count.trainings} sessions
                </p>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
