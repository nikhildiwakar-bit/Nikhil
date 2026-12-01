import type { Player } from "@prisma/client";
import type { FieldDef } from "@/components/forms/resource-form";
import { GENDERS, PLAYER_STATUSES, POSITIONS } from "@/lib/validation/resources";
import { titleCase } from "@/lib/format";

const opts = (xs: readonly string[]) => xs.map((v) => ({ value: v, label: titleCase(v) }));

export function playerFields(
  p?: Player | null,
  opts2: { allowAccount?: boolean } = {},
): FieldDef[] {
  const fields: FieldDef[] = [
    ...(!p
      ? [
          {
            name: "photo",
            label: "Photo",
            type: "photo" as const,
            wide: true,
            photoUploadUrl: "/api/v1/players/:id/photo",
          },
        ]
      : []),
    {
      name: "fullName",
      label: "Full name",
      required: true,
      maxLength: 120,
      defaultValue: p?.fullName,
    },
    {
      name: "jerseyNumber",
      label: "Jersey number",
      type: "number",
      min: 0,
      max: 99,
      defaultValue: p?.jerseyNumber,
    },
    {
      name: "position",
      label: "Position",
      type: "select",
      options: opts(POSITIONS),
      defaultValue: p?.position,
    },
    {
      name: "gender",
      label: "Gender",
      type: "select",
      options: opts(GENDERS),
      defaultValue: p?.gender,
      help: "Used for mixed-division line ratios.",
    },
    {
      name: "status",
      label: "Status",
      type: "select",
      required: true,
      options: opts(PLAYER_STATUSES),
      defaultValue: p?.status ?? "ACTIVE",
    },
    {
      name: "joinedAt",
      label: "Joined on",
      type: "date",
      defaultValue: p?.joinedAt?.toISOString(),
    },
    { name: "email", label: "E-mail", type: "email", maxLength: 254, defaultValue: p?.email },
    { name: "phone", label: "Phone", maxLength: 32, defaultValue: p?.phone },
    {
      name: "emergencyContact",
      label: "Emergency contact",
      maxLength: 200,
      defaultValue: p?.emergencyContact,
    },
  ];
  if (opts2.allowAccount)
    fields.push({
      name: "createAccount",
      label: "Create a login and e-mail an invite (needs e-mail)",
      type: "checkbox",
      wide: true,
    });
  return fields;
}
