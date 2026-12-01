import { redirect } from "next/navigation";
import { isOpenAccess } from "@/server/auth/mode";
import type { Metadata } from "next";
import { ResourceForm } from "@/components/forms/resource-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requirePageActor } from "@/server/auth/current-user";
import { ROLE_LABELS } from "@/server/auth/permissions";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "Account" };

export default async function AccountPage() {
  // No accounts to manage without sign-in.
  if (isOpenAccess()) redirect("/dashboard");
  const actor = await requirePageActor();
  const prefs = await db.user.findUniqueOrThrow({
    where: { id: actor.id },
    select: { emailNotifications: true },
  });
  return (
    <>
      <PageHeader title="Account" description="Your sign-in details." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Profile</CardTitle>
            <p className="text-sm text-muted-foreground">
              Signed in as <span className="font-medium text-foreground">{actor.email}</span>{" "}
              <Badge tone="primary" className="ml-1">
                {ROLE_LABELS[actor.role]}
              </Badge>
            </p>
          </CardHeader>
          <CardContent>
            <ResourceForm
              method="PATCH"
              action="/api/auth/account"
              submitLabel="Save name"
              successMessage="Name updated"
              className="sm:grid-cols-1"
              fields={[
                {
                  name: "name",
                  label: "Display name",
                  required: true,
                  maxLength: 120,
                  defaultValue: actor.name,
                },
              ]}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Change password</CardTitle>
            <p className="text-sm text-muted-foreground">
              You&apos;ll stay signed in here; other devices are signed out.
            </p>
          </CardHeader>
          <CardContent>
            <ResourceForm
              method="POST"
              action="/api/auth/change-password"
              submitLabel="Change password"
              successMessage="Password changed. Other devices have been signed out."
              resetOnSuccess
              className="sm:grid-cols-1"
              fields={[
                {
                  name: "currentPassword",
                  label: "Current password",
                  type: "password",
                  required: true,
                },
                {
                  name: "password",
                  label: "New password",
                  type: "password",
                  required: true,
                  help: "At least 10 characters, with a letter and a number.",
                },
                {
                  name: "confirmPassword",
                  label: "Confirm new password",
                  type: "password",
                  required: true,
                },
              ]}
            />
          </CardContent>
        </Card>
      </div>
      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Notifications</CardTitle>
          <p className="text-sm text-muted-foreground">
            You always get in-app notifications (the bell). E-mail copies are sent when the
            team&apos;s e-mail service is set up.
          </p>
        </CardHeader>
        <CardContent>
          <ResourceForm
            method="PATCH"
            action="/api/auth/account"
            submitLabel="Save preference"
            successMessage="Notification preference saved"
            fields={[
              {
                name: "emailNotifications",
                label: "E-mail me about new training, matches and announcements",
                type: "checkbox",
                wide: true,
                defaultValue: prefs.emailNotifications,
              },
            ]}
          />
        </CardContent>
      </Card>
    </>
  );
}
