import type { Metadata } from "next";
import { Check, ExternalLink, Image as ImageIcon, PlayCircle, Trash2 } from "lucide-react";
import { ActionButton } from "@/components/forms/action-button";
import { ResourceForm } from "@/components/forms/resource-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { requirePageActor } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { load } from "@/server/page";
import { listMedia } from "@/server/services/media";
import { uploadsEnabled } from "@/server/services/uploads";
import { MediaUpload } from "@/components/uploads/media-upload";
import { listMatches } from "@/server/services/matches";
import { listTournaments } from "@/server/services/tournaments";

export const metadata: Metadata = { title: "Media" };

export default async function MediaPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; tournamentId?: string; pending?: string }>;
}) {
  const actor = await requirePageActor();
  const f = await searchParams;
  const [{ items }, matches, tournaments] = await Promise.all([
    load(listMedia(actor, { pageSize: 60, ...f })),
    load(listMatches(actor, { pageSize: 50 })),
    load(listTournaments(actor, { pageSize: 50 })),
  ]);
  const isManager = can(actor.role, "media:manage");
  return (
    <>
      <PageHeader
        title="Media"
        description="Photos and videos from training, matches and tournaments."
      />
      {uploadsEnabled() && (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Upload</CardTitle>
            <p className="text-sm text-muted-foreground">
              Photos up to 10 MB, videos up to 100 MB.
              {!isManager && " Your items appear after an admin approves them."}
            </p>
          </CardHeader>
          <CardContent>
            <MediaUpload isManager={isManager} />
          </CardContent>
        </Card>
      )}
      <Card className="mb-6">
        <CardHeader>
          <CardTitle>Add media by link</CardTitle>
          <p className="text-sm text-muted-foreground">
            Paste an https link to a hosted photo or video (e.g. YouTube).
            {!isManager && " Your items appear after an admin approves them."}
          </p>
        </CardHeader>
        <CardContent>
          <ResourceForm
            method="POST"
            action="/api/v1/media"
            submitLabel="Add"
            successMessage={isManager ? "Media added" : "Submitted for approval"}
            resetOnSuccess
            fields={[
              {
                name: "type",
                label: "Type",
                type: "select",
                required: true,
                options: [
                  { value: "PHOTO", label: "Photo" },
                  { value: "VIDEO", label: "Video" },
                ],
                defaultValue: "PHOTO",
              },
              { name: "url", label: "URL", type: "url", required: true, placeholder: "https://…" },
              { name: "caption", label: "Caption", maxLength: 500, wide: true },
              {
                name: "matchId",
                label: "Match",
                type: "select",
                options: matches.items.map((m) => ({ value: m.id, label: `vs ${m.opponentName}` })),
              },
              {
                name: "tournamentId",
                label: "Tournament",
                type: "select",
                options: tournaments.items.map((t) => ({ value: t.id, label: t.name })),
              },
            ]}
          />
        </CardContent>
      </Card>
      <form className="mb-4 flex flex-wrap gap-2" aria-label="Filter media">
        <select
          name="type"
          defaultValue={f.type ?? ""}
          aria-label="Type"
          className="h-10 rounded-md border bg-surface px-3 text-sm"
        >
          <option value="">Photos & videos</option>
          <option value="PHOTO">Photos</option>
          <option value="VIDEO">Videos</option>
        </select>
        {tournaments.items.length > 0 && (
          <select
            name="tournamentId"
            defaultValue={f.tournamentId ?? ""}
            aria-label="Tournament"
            className="h-10 rounded-md border bg-surface px-3 text-sm"
          >
            <option value="">All tournaments</option>
            {tournaments.items.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        )}
        {isManager && (
          <label className="flex h-10 items-center gap-2 rounded-md border px-3 text-sm">
            <input
              type="checkbox"
              name="pending"
              value="true"
              defaultChecked={f.pending === "true"}
              className="accent-[hsl(var(--primary))]"
            />{" "}
            Awaiting approval
          </label>
        )}
        <button className="h-10 rounded-md border px-4 text-sm font-medium hover:bg-muted">
          Filter
        </button>
      </form>
      {items.length === 0 ? (
        <EmptyState
          icon={ImageIcon}
          title="No media yet"
          description="Add the first team photo or video above."
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((m) => (
            <Card key={m.id} className="overflow-hidden">
              <a
                href={m.url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="relative block aspect-video bg-muted"
              >
                {m.type === "PHOTO" ? (
                  // eslint-disable-next-line @next/next/no-img-element -- arbitrary external hosts until Cloudinary (Phase 8)
                  <img
                    src={m.url}
                    alt={m.caption ?? "Team photo"}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="flex h-full items-center justify-center">
                    <PlayCircle className="h-12 w-12 text-primary" />
                  </span>
                )}
                {!m.approved && (
                  <Badge tone="warning" className="absolute left-2 top-2">
                    Pending approval
                  </Badge>
                )}
              </a>
              <div className="flex items-start justify-between gap-2 p-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {m.caption ?? (m.type === "PHOTO" ? "Photo" : "Video")}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {m.uploader?.name ?? "Former member"}{" "}
                    <ExternalLink className="inline h-3 w-3" />
                  </p>
                </div>
                <div className="flex shrink-0">
                  {isManager && !m.approved && (
                    <ActionButton
                      size="icon"
                      variant="ghost"
                      method="PATCH"
                      url={`/api/v1/media/${m.id}`}
                      body={{ approved: true }}
                      successMessage="Approved"
                      aria-label="Approve"
                    >
                      <Check className="h-4 w-4 text-success" />
                    </ActionButton>
                  )}
                  {(isManager || m.uploaderId === actor.id) && (
                    <ActionButton
                      size="icon"
                      variant="ghost"
                      method="DELETE"
                      url={`/api/v1/media/${m.id}`}
                      confirm="Delete this item?"
                      successMessage="Deleted"
                      aria-label="Delete"
                    >
                      <Trash2 className="h-4 w-4 text-danger" />
                    </ActionButton>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
