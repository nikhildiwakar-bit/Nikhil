import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { AppError, notFound } from "@/server/errors";
import { type Actor, assertCan } from "@/server/auth/actor";
import { can } from "@/server/auth/permissions";
import {
  attendanceBulkSchema,
  trainingCreateSchema,
  trainingUpdateSchema,
} from "@/lib/validation/resources";
import { audit } from "./audit";
import { notifyTeam } from "./notifications";
import { parsePagination } from "./pagination";
import { playerScope } from "./players";

async function assertCoachInTeam(actor: Actor, coachId: string | null | undefined) {
  if (!coachId) return;
  const ok = await db.coach.count({ where: { id: coachId, teamId: actor.teamId } });
  if (!ok)
    throw new AppError("VALIDATION_ERROR", "Coach not found", { coachId: ["Coach not found"] });
}

export async function listTrainings(actor: Actor, params: Record<string, unknown> = {}) {
  assertCan(actor, "training:read");
  const { skip, take, page, pageSize } = parsePagination(params);
  const when = params.when === "past" ? "past" : params.when === "all" ? "all" : "upcoming";
  const now = new Date();
  const where: Prisma.TrainingSessionWhereInput = {
    teamId: actor.teamId,
    ...(when === "upcoming" && { endsAt: { gte: now } }),
    ...(when === "past" && { endsAt: { lt: now } }),
  };
  const [items, total] = await db.$transaction([
    db.trainingSession.findMany({
      where,
      orderBy: { startsAt: when === "past" ? "desc" : "asc" },
      include: {
        coach: { select: { id: true, fullName: true } },
        _count: { select: { attendance: true } },
      },
      skip,
      take,
    }),
    db.trainingSession.count({ where }),
  ]);
  return { items, total, page, pageSize };
}

export async function getTraining(actor: Actor, id: string) {
  assertCan(actor, "training:read");
  const t = await db.trainingSession.findFirst({
    where: { id, teamId: actor.teamId },
    include: { coach: { select: { id: true, fullName: true } } },
  });
  if (!t) throw notFound("Training session");
  return t;
}

export async function createTraining(actor: Actor, input: unknown) {
  assertCan(actor, "training:manage");
  const data = trainingCreateSchema.parse(input);
  await assertCoachInTeam(actor, data.coachId);
  const t = await db.trainingSession.create({
    data: { ...data, coachId: data.coachId ?? actor.coachId, teamId: actor.teamId },
  });
  await notifyTeam(actor, {
    type: "TRAINING",
    title: `New training: ${t.title}`,
    body: `${t.location}`,
    link: `/training/${t.id}`,
  });
  await audit(actor.id, "create", "TrainingSession", t.id);
  return t;
}

export async function updateTraining(actor: Actor, id: string, input: unknown) {
  assertCan(actor, "training:manage");
  const data = trainingUpdateSchema.parse(input);
  const existing = await getTraining(actor, id);
  const startsAt = data.startsAt ?? existing.startsAt;
  const endsAt = data.endsAt ?? existing.endsAt;
  if (endsAt <= startsAt)
    throw new AppError("VALIDATION_ERROR", "End must be after start", {
      endsAt: ["End must be after start"],
    });
  await assertCoachInTeam(actor, data.coachId);
  const t = await db.trainingSession.update({ where: { id }, data });
  if (data.cancelled && !existing.cancelled) {
    await notifyTeam(actor, {
      type: "TRAINING",
      title: `Training cancelled: ${t.title}`,
      link: `/training/${t.id}`,
    });
  }
  await audit(actor.id, "update", "TrainingSession", id);
  return t;
}

export async function deleteTraining(actor: Actor, id: string) {
  assertCan(actor, "training:manage");
  await getTraining(actor, id);
  await db.trainingSession.delete({ where: { id } });
  await audit(actor.id, "delete", "TrainingSession", id);
}

/**
 * Roster for a session with current attendance. Managers get every player in
 * their scope; players get only their own row.
 */
export async function getAttendance(actor: Actor, trainingId: string) {
  await getTraining(actor, trainingId);
  const players = await db.player.findMany({
    where: { AND: [playerScope(actor), { status: { in: ["ACTIVE", "INJURED"] } }] },
    orderBy: [{ jerseyNumber: { sort: "asc", nulls: "last" } }, { fullName: "asc" }],
    select: {
      id: true,
      fullName: true,
      jerseyNumber: true,
      status: true,
      attendance: { where: { trainingId }, select: { status: true, note: true } },
    },
  });
  return players.map(({ attendance, ...p }) => ({ ...p, attendance: attendance[0] ?? null }));
}

export async function saveAttendance(actor: Actor, trainingId: string, input: unknown) {
  assertCan(actor, "attendance:manage");
  const { records } = attendanceBulkSchema.parse(input);
  const training = await getTraining(actor, trainingId);
  if (training.startsAt.getTime() > Date.now() + 24 * 60 * 60 * 1000) {
    throw new AppError(
      "BAD_REQUEST",
      "Attendance can be recorded from 24 hours before the session starts",
    );
  }
  const ids = [...new Set(records.map((r) => r.playerId))];
  const allowed = await db.player.count({
    where: { AND: [playerScope(actor), { id: { in: ids } }] },
  });
  if (allowed !== ids.length)
    throw new AppError("FORBIDDEN", "You can only record attendance for your players");
  await db.$transaction(
    records.map((r) =>
      db.attendance.upsert({
        where: { trainingId_playerId: { trainingId, playerId: r.playerId } },
        create: {
          trainingId,
          playerId: r.playerId,
          status: r.status,
          note: r.note ?? null,
          markedById: actor.id,
        },
        update: { status: r.status, note: r.note ?? null, markedById: actor.id },
      }),
    ),
  );
  await audit(actor.id, "save_attendance", "TrainingSession", trainingId, {
    count: records.length,
  });
  return getAttendance(actor, trainingId);
}

/** Attendance rate summary used on dashboards. */
export async function attendanceSummary(actor: Actor, days = 30) {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const scope = can(actor.role, "attendance:read:all")
    ? playerScope(actor)
    : { id: actor.playerId ?? "__none__" };
  const groups = await db.attendance.groupBy({
    by: ["status"],
    where: { training: { teamId: actor.teamId, startsAt: { gte: since } }, player: scope },
    _count: { _all: true },
  });
  const counts = Object.fromEntries(groups.map((g) => [g.status, g._count._all])) as Record<
    string,
    number
  >;
  const total = groups.reduce((s, g) => s + g._count._all, 0);
  const attended = (counts.PRESENT ?? 0) + (counts.LATE ?? 0);
  return { total, attended, rate: total ? Math.round((attended / total) * 100) : null, counts };
}
