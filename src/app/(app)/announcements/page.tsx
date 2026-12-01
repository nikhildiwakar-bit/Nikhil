import type { Metadata } from "next";
import { Megaphone, Pin, PinOff, Trash2 } from "lucide-react";
import { ActionButton } from "@/components/forms/action-button";
import { ResourceForm } from "@/components/forms/resource-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { requirePageActor } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { getTimezone, load } from "@/server/page";
import { listAnnouncements } from "@/server/services/announcements";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Announcements" };

export default async function AnnouncementsPage() {
  const actor = await requirePageActor();
  const [{ items }, tz] = await Promise.all([
    load(listAnnouncements(actor, { pageSize: 50 })),
    getTimezone(actor.teamId),
  ]);
  const canManage = can(actor.role, "announcements:manage");
  return (
    <>
      <PageHeader title="Announcements" description="News and updates for the whole team." />
      {canManage && (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Post an announcement</CardTitle>
          </CardHeader>
          <CardContent>
            <ResourceForm
              method="POST"
              action="/api/v1/announcements"
              submitLabel="Post"
              successMessage="Announcement posted. The team has been notified."
              resetOnSuccess
              fields={[
                { name: "title", label: "Title", required: true, maxLength: 160, wide: true },
                {
                  name: "body",
                  label: "Message",
                  type: "textarea",
                  required: true,
                  maxLength: 10000,
                },
                { name: "pinned", label: "Pin to top", type: "checkbox" },
              ]}
            />
          </CardContent>
        </Card>
      )}
      {items.length === 0 ? (
        <EmptyState icon={Megaphone} title="No announcements yet" />
      ) : (
        <div className="flex flex-col gap-4">
          {items.map((a) => (
            <Card key={a.id} id={a.id} className="scroll-mt-24 p-5">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h2 className="text-lg font-semibold">
                    {a.title}{" "}
                    {a.pinned && (
                      <Badge tone="primary" className="ml-1 align-middle">
                        Pinned
                      </Badge>
                    )}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {a.author?.name ?? "Former member"} · {formatDateTime(a.createdAt, tz)}
                  </p>
                </div>
                {canManage && (
                  <div className="flex gap-1">
                    <ActionButton
                      variant="ghost"
                      size="sm"
                      method="PATCH"
                      url={`/api/v1/announcements/${a.id}`}
                      body={{ pinned: !a.pinned }}
                      successMessage={a.pinned ? "Unpinned" : "Pinned"}
                    >
                      {a.pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}{" "}
                      {a.pinned ? "Unpin" : "Pin"}
                    </ActionButton>
                    <ActionButton
                      variant="ghost"
                      size="sm"
                      method="DELETE"
                      url={`/api/v1/announcements/${a.id}`}
                      confirm="Delete this announcement?"
                      successMessage="Announcement deleted"
                      className="text-danger"
                    >
                      <Trash2 className="h-4 w-4" /> Delete
                    </ActionButton>
                  </div>
                )}
              </div>
              <p className="mt-3 whitespace-pre-wrap text-sm">{a.body}</p>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
