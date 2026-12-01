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
    {
      name: "photoUrl",
      label: "Photo URL",
      type: "url",
      wide: true,
      help: "Direct uploads arrive with media storage (Phase 8).",
      defaultValue: p?.photoUrl,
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
