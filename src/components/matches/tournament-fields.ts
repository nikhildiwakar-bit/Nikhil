import type { Tournament } from "@prisma/client";
import type { FieldDef } from "@/components/forms/resource-form";

export function tournamentFields(t?: Tournament | null): FieldDef[] {
  return [
    { name: "name", label: "Name", required: true, maxLength: 160, defaultValue: t?.name },
    { name: "organizer", label: "Organizer", maxLength: 160, defaultValue: t?.organizer },
    {
      name: "location",
      label: "Location",
      required: true,
      maxLength: 200,
      defaultValue: t?.location,
    },
    {
      name: "startDate",
      label: "Start date",
      type: "date",
      required: true,
      defaultValue: t?.startDate?.toISOString(),
    },
    {
      name: "endDate",
      label: "End date",
      type: "date",
      required: true,
      defaultValue: t?.endDate?.toISOString(),
    },
    { name: "notes", label: "Notes", type: "textarea", maxLength: 4000, defaultValue: t?.notes },
  ];
}
