import "server-only";
import { db } from "@/server/db";
import { type Actor, assertCan } from "@/server/auth/actor";
import { settingsUpdateSchema } from "@/lib/validation/resources";
import { audit } from "./audit";

export async function getSettings(actor: Actor) {
  const team = await db.team.findUniqueOrThrow({
    where: { id: actor.teamId },
    include: { settings: true },
  });
  return {
    teamName: team.name,
    primaryColor: team.settings?.primaryColor ?? null,
    accentColor: team.settings?.accentColor ?? null,
    logoUrl: team.settings?.logoUrl ?? null,
    timezone: team.settings?.timezone ?? "Asia/Kolkata",
  };
}

export async function updateSettings(actor: Actor, input: unknown) {
  assertCan(actor, "settings:manage");
  const { teamName, ...s } = settingsUpdateSchema.parse(input);
  await db.$transaction([
    ...(teamName
      ? [db.team.update({ where: { id: actor.teamId }, data: { name: teamName } })]
      : []),
    db.teamSettings.upsert({
      where: { teamId: actor.teamId },
      create: { teamId: actor.teamId, ...s },
      update: s,
    }),
  ]);
  await audit(actor.id, "update", "Settings", actor.teamId);
  return getSettings(actor);
}
