import { isOpenAccess } from "@/server/auth/mode";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ResourceForm } from "@/components/forms/resource-form";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requirePageActor } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";

export const metadata: Metadata = { title: "Add coach" };

export default async function NewCoachPage() {
  const actor = await requirePageActor();
  if (!can(actor.role, "coaches:manage")) redirect("/forbidden");
  return (
    <>
      <PageHeader
        title="Add coach"
        description="Add a coach profile. You can give them a login now or later."
      />
      <Card>
        <CardContent className="pt-5">
          <ResourceForm
            method="POST"
            action="/api/v1/coaches"
            submitLabel="Add coach"
            successMessage="Coach added"
            redirectTo="/coaches/:id"
            fields={[
              { name: "fullName", label: "Full name", required: true, maxLength: 120 },
              { name: "email", label: "E-mail", type: "email", maxLength: 254 },
              { name: "phone", label: "Phone", maxLength: 32 },
              {
                name: "responsibilities",
                label: "Responsibilities",
                placeholder: "Offense, Fitness",
                help: "Comma-separated",
              },
              { name: "bio", label: "Bio", type: "textarea", maxLength: 2000 },
              ...(isOpenAccess()
                ? []
                : [
                    {
                      name: "createAccount",
                      label: "Create a login and e-mail an invite (needs e-mail)",
                      type: "checkbox" as const,
                      wide: true,
                    },
                  ]),
            ]}
          />
        </CardContent>
      </Card>
    </>
  );
}
