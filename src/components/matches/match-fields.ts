import type { Match } from "@prisma/client";
import type { FieldDef } from "@/components/forms/resource-form";
import { MATCH_STATUSES } from "@/lib/validation/resources";
import { titleCase } from "@/lib/format";

export function matchFields(
  tournaments: { id: string; name: string }[],
  m?: Match | null,
  defaults: { tournamentId?: string } = {},
): FieldDef[] {
  return [
    {
      name: "opponentName",
      label: "Opponent",
      required: true,
      maxLength: 120,
      defaultValue: m?.opponentName,
    },
    {
      name: "startsAt",
      label: "Date & time",
      type: "datetime",
      required: true,
      defaultValue: m?.startsAt?.toISOString(),
    },
    {
      name: "location",
      label: "Location",
      required: true,
      maxLength: 200,
      defaultValue: m?.location,
    },
    {
      name: "status",
      label: "Status",
      type: "select",
      required: true,
      options: MATCH_STATUSES.map((s) => ({ value: s, label: titleCase(s) })),
      defaultValue: m?.status ?? "SCHEDULED",
    },
    {
      name: "tournamentId",
      label: "Tournament",
      type: "select",
      options: tournaments.map((t) => ({ value: t.id, label: t.name })),
      defaultValue: m?.tournamentId ?? defaults.tournamentId,
    },
    {
      name: "round",
      label: "Round",
      placeholder: "Pool A, Final…",
      maxLength: 60,
      defaultValue: m?.round,
    },
    {
      name: "ourScore",
      label: "Our score",
      type: "number",
      min: 0,
      max: 99,
      defaultValue: m?.ourScore,
    },
    {
      name: "theirScore",
      label: "Their score",
      type: "number",
      min: 0,
      max: 99,
      defaultValue: m?.theirScore,
    },
    {
      name: "spiritScore",
      label: "Spirit score (0–20)",
      type: "number",
      min: 0,
      max: 20,
      defaultValue: m?.spiritScore,
    },
  ];
}
