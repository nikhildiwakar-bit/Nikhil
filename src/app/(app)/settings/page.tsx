import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ResourceForm } from "@/components/forms/resource-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requirePageActor } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { load } from "@/server/page";
import { getSettings } from "@/server/services/settings";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const actor = await requirePageActor();
  if (!can(actor.role, "settings:manage")) redirect("/forbidden");
  const s = await load(getSettings(actor));
  return (
    <>
      <PageHeader title="Settings" description="System settings (Super Admin only)." />
      <Card>
        <CardHeader>
          <CardTitle>Team & branding</CardTitle>
          <p className="text-sm text-muted-foreground">
            Leave colours empty to use the default placeholder palette. Colours apply across the app
            as soon as you save.
          </p>
        </CardHeader>
        <CardContent>
          <ResourceForm
            method="PATCH"
            action="/api/v1/settings"
            submitLabel="Save settings"
            successMessage="Settings saved"
            fields={[
              {
                name: "teamName",
                label: "Team name",
                required: true,
                maxLength: 80,
                defaultValue: s.teamName,
              },
              {
                name: "timezone",
                label: "Time zone",
                required: true,
                defaultValue: s.timezone,
                help: "IANA name, e.g. Asia/Kolkata. Used for all dates.",
              },
              {
                name: "primaryColor",
                label: "Primary colour",
                placeholder: "#ff5500",
                defaultValue: s.primaryColor,
              },
              {
                name: "accentColor",
                label: "Accent colour",
                placeholder: "#111827",
                defaultValue: s.accentColor,
              },
              {
                name: "logoUrl",
                label: "Logo URL",
                type: "url",
                wide: true,
                defaultValue: s.logoUrl,
                help: "Shown in the sidebar and header.",
              },
            ]}
          />
        </CardContent>
      </Card>
    </>
  );
}
