import type { Metadata } from "next";
import Link from "next/link";
import { Bell, CheckCheck } from "lucide-react";
import { ActionButton } from "@/components/forms/action-button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { requirePageActor } from "@/server/auth/current-user";
import { getTimezone, load } from "@/server/page";
import { listNotifications } from "@/server/services/notifications";
import { formatDateTime, titleCase } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const actor = await requirePageActor();
  const [{ items, unread }, tz] = await Promise.all([
    load(listNotifications(actor, { pageSize: 50 })),
    getTimezone(actor.teamId),
  ]);
  return (
    <>
      <PageHeader
        title="Notifications"
        description={unread ? `${unread} unread` : "You're all caught up."}
        actions={
          unread > 0 && (
            <ActionButton
              variant="outline"
              method="POST"
              url="/api/v1/notifications/read-all"
              successMessage="All marked as read"
            >
              <CheckCheck className="h-4 w-4" /> Mark all read
            </ActionButton>
          )
        }
      />
      {items.length === 0 ? (
        <EmptyState
          icon={Bell}
          title="No notifications"
          description="Training, match and announcement updates will appear here."
        />
      ) : (
        <Card className="divide-y">
          {items.map((n) => (
            <div
              key={n.id}
              className={cn("flex items-start gap-3 p-4", !n.readAt && "bg-primary/5")}
            >
              <span
                className={cn(
                  "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                  n.readAt ? "bg-transparent" : "bg-primary",
                )}
                aria-label={n.readAt ? undefined : "Unread"}
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">
                  {titleCase(n.type)} · {formatDateTime(n.createdAt, tz)}
                </p>
                {n.link ? (
                  <Link href={n.link} className="font-medium hover:text-primary hover:underline">
                    {n.title}
                  </Link>
                ) : (
                  <p className="font-medium">{n.title}</p>
                )}
                {n.body && <p className="line-clamp-2 text-sm text-muted-foreground">{n.body}</p>}
              </div>
              {!n.readAt && (
                <ActionButton
                  size="sm"
                  variant="ghost"
                  method="PATCH"
                  url={`/api/v1/notifications/${n.id}`}
                  successMessage="Marked as read"
                >
                  Mark read
                </ActionButton>
              )}
            </div>
          ))}
        </Card>
      )}
    </>
  );
}
