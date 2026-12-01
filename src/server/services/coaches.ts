import "server-only";
import { db } from "@/server/db";
import { AppError, notFound } from "@/server/errors";
import { type Actor, assertCan } from "@/server/auth/actor";
import { can } from "@/server/auth/permissions";
import {
  coachAssignSchema,
  coachCreateSchema,
  coachUpdateSchema,
} from "@/lib/validation/resources";
import { sendInvite } from "./auth";
import { assertMailConfigured } from "@/server/mail";
import { audit } from "./audit";
import { accountState } from "./players";

export async function listCoaches(actor: Actor) {
  assertCan(actor, "coaches:read");
  const showContact = can(actor.role, "coaches:manage");
  const coaches = await db.coach.findMany({
    where: { teamId: actor.teamId },
    orderBy: { fullName: "asc" },
    include: {
      user: { select: { isActive: true, passwordHash: true } },
      _count: { select: { players: true, trainings: true } },
    },
  });
  return coaches.map(({ user, ...c }) => {
    const base = { ...c, account: accountState(user) };
    // Contact details and login status are for admins only.
    return showContact ? base : { ...base, email: null, phone: null, account: undefined };
  });
}

export async function getCoach(actor: Actor, id: string) {
  assertCan(actor, "coaches:read");
  const coach = await db.coach.findFirst({
    where: { id, teamId: actor.teamId },
    include: {
      user: { select: { isActive: true, passwordHash: true } },
      players: {
        select: { id: true, fullName: true, jerseyNumber: true, status: true },
        orderBy: { fullName: "asc" },
      },
      trainings: {
        where: { startsAt: { gte: new Date() } },
        orderBy: { startsAt: "asc" },
        take: 10,
      },
    },
  });
  if (!coach) throw notFound("Coach");
  // Players only see a coach's public profile, not the roster assignment.
  const withAccount = {
    ...coach,
    account: accountState(coach.user),
    user: undefined,
  };
  if (can(actor.role, "coaches:manage")) return withAccount;
  // Others see the public profile only: no contact details or roster assignment
  // (a coach still sees their own assigned players).
  return {
    ...withAccount,
    email: null,
    phone: null,
    players: actor.coachId === id ? coach.players : [],
  };
}

/** Creates the coach's login (role COACH) and profile together, then e-mails an invite. */
/** Creates a coach profile; optionally also a login (role COACH) with an e-mailed invite. */
export async function createCoach(actor: Actor, input: unknown) {
  assertCan(actor, "coaches:manage");
  const { createAccount, ...data } = coachCreateSchema.parse(input);
  if (createAccount && !data.email)
    throw new AppError("VALIDATION_ERROR", "E-mail is required to create a login", {
      email: ["Required to create a login"],
    });
  if (createAccount) assertMailConfigured();
  const coach = await db.$transaction(async (tx) => {
    const user =
      createAccount && data.email
        ? await tx.user.create({
            data: { teamId: actor.teamId, email: data.email, name: data.fullName, role: "COACH" },
          })
        : null;
    return tx.coach.create({ data: { ...data, teamId: actor.teamId, userId: user?.id } });
  });
  const inviteEmailed =
    coach.userId && data.email
      ? (await sendInvite({ id: coach.userId, email: data.email, name: coach.fullName })).delivered
      : undefined;
  await audit(actor.id, "create", "Coach", coach.id);
  return { coach, inviteEmailed };
}

/** Give an existing (profile-only) coach a login and e-mail an invitation. */
export async function createCoachAccount(actor: Actor, id: string) {
  assertCan(actor, "coaches:manage");
  const coach = await db.coach.findFirst({ where: { id, teamId: actor.teamId } });
  if (!coach) throw notFound("Coach");
  if (coach.userId) throw new AppError("CONFLICT", "This coach already has a login");
  if (!coach.email) throw new AppError("BAD_REQUEST", "Add an e-mail address to this coach first");
  assertMailConfigured();
  const user = await db.$transaction(async (tx) => {
    const u = await tx.user.create({
      data: { teamId: actor.teamId, email: coach.email!, name: coach.fullName, role: "COACH" },
    });
    await tx.coach.update({ where: { id }, data: { userId: u.id } });
    return u;
  });
  const mail = await sendInvite(user);
  await audit(actor.id, "create_account", "Coach", id);
  return { inviteEmailed: mail.delivered };
}

export async function updateCoach(actor: Actor, id: string, input: unknown) {
  assertCan(actor, "coaches:manage");
  const data = coachUpdateSchema.parse(input);
  const existing = await db.coach.findFirst({
    where: { id, teamId: actor.teamId },
    select: { id: true },
  });
  if (!existing) throw notFound("Coach");
  const coach = await db.coach.update({ where: { id }, data });
  await audit(actor.id, "update", "Coach", id);
  return coach;
}

/** Deletes the coach profile and, if they have one, their login account. */
export async function deleteCoach(actor: Actor, id: string) {
  assertCan(actor, "coaches:manage");
  const coach = await db.coach.findFirst({ where: { id, teamId: actor.teamId } });
  if (!coach) throw notFound("Coach");
  await db.$transaction([
    db.coach.delete({ where: { id } }),
    ...(coach.userId ? [db.user.delete({ where: { id: coach.userId } })] : []),
  ]);
  await audit(actor.id, "delete", "Coach", id);
}

/** Replace the set of players assigned to a coach. */
export async function assignPlayers(actor: Actor, id: string, input: unknown) {
  assertCan(actor, "coaches:manage");
  const { playerIds } = coachAssignSchema.parse(input);
  const coach = await db.coach.findFirst({
    where: { id, teamId: actor.teamId },
    select: { id: true },
  });
  if (!coach) throw notFound("Coach");
  const valid = await db.player.count({ where: { id: { in: playerIds }, teamId: actor.teamId } });
  if (valid !== new Set(playerIds).size)
    throw new AppError("BAD_REQUEST", "One or more players were not found");
  const updated = await db.coach.update({
    where: { id },
    data: { players: { set: playerIds.map((pid) => ({ id: pid })) } },
    include: { players: { select: { id: true, fullName: true } } },
  });
  await audit(actor.id, "assign_players", "Coach", id, { count: playerIds.length });
  return updated.players;
}
