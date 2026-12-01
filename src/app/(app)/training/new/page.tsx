import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ResourceForm } from "@/components/forms/resource-form";
import { trainingFields } from "@/components/training/training-fields";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requirePageActor } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { load } from "@/server/page";
import { listCoaches } from "@/server/services/coaches";

export const metadata: Metadata = { title: "New training session" };

export default async function NewTrainingPage() {
  const actor = await requirePageActor();
  if (!can(actor.role, "training:manage")) redirect("/forbidden");
  const coaches = await load(listCoaches(actor));
  return (
    <>
      <PageHeader title="New training session" description="The team is notified when you save." />
      <Card>
        <CardContent className="pt-5">
          <ResourceForm
            fields={trainingFields(coaches)}
            method="POST"
            action="/api/v1/training"
            submitLabel="Create session"
            successMessage="Session created"
            redirectTo="/training/:id"
          />
        </CardContent>
      </Card>
    </>
  );
}
