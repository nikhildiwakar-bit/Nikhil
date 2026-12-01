import type { TrainingSession } from "@prisma/client";
import type { FieldDef } from "@/components/forms/resource-form";

export function trainingFields(
  coaches: { id: string; fullName: string }[],
  t?: TrainingSession | null,
): FieldDef[] {
  const fields: FieldDef[] = [
    {
      name: "title",
      label: "Title",
      required: true,
      maxLength: 120,
      defaultValue: t?.title,
      wide: true,
    },
    {
      name: "startsAt",
      label: "Starts",
      type: "datetime",
      required: true,
      defaultValue: t?.startsAt?.toISOString(),
    },
    {
      name: "endsAt",
      label: "Ends",
      type: "datetime",
      required: true,
      defaultValue: t?.endsAt?.toISOString(),
    },
    {
      name: "location",
      label: "Location",
      required: true,
      maxLength: 200,
      defaultValue: t?.location,
    },
    {
      name: "coachId",
      label: "Coach",
      type: "select",
      options: coaches.map((c) => ({ value: c.id, label: c.fullName })),
      defaultValue: t?.coachId,
    },
    { name: "notes", label: "Notes", type: "textarea", maxLength: 4000, defaultValue: t?.notes },
  ];
  if (!t)
    fields.push({
      name: "repeatWeeks",
      label: "Repeat weekly for (weeks)",
      type: "number",
      min: 1,
      max: 26,
      defaultValue: 1,
      help: "1 = just this session. Up to 26 weeks; each week gets its own session.",
    });
  if (t)
    fields.push({
      name: "cancelled",
      label: "Session cancelled",
      type: "checkbox",
      defaultValue: t.cancelled,
    });
  return fields;
}
