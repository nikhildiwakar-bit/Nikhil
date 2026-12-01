import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { AppError, notFound } from "@/server/errors";
import { type Actor, assertCan } from "@/server/auth/actor";
import { can } from "@/server/auth/permissions";
import { randomUUID } from "node:crypto";
import {
  attendanceBulkSchema,
  attendanceReportSchema,
  rsvpSchema,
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
        rsvps: { select: { status: true, playerId: true } },
      },
      skip,
      take,
    }),
    db.trainingSession.count({ where }),
  ]);
  return {
    // Everyone sees the RSVP totals; only the player's own answer is returned individually.
    items: items.map(({ rsvps, ...t }) => ({
      ...t,
      rsvpCounts: {
        GOING: rsvps.filter((r) => r.status === "GOING").length,
        MAYBE: rsvps.filter((r) => r.status === "MAYBE").length,
        NOT_GOING: rsvps.filter((r) => r.status === "NOT_GOING").length,
      },
      myRsvp: rsvps.find((r) => r.playerId === actor.playerId)?.status ?? null,
    })),
    total,
    page,
    pageSize,
  };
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

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Creates one session, or a weekly series when `repeatWeeks` > 1. Returns the first session. */
export async function createTraining(actor: Actor, input: unknown) {
  assertCan(actor, "training:manage");
  const { repeatWeeks, ...data } = trainingCreateSchema.parse(input);
  await assertCoachInTeam(actor, data.coachId);
  const weeks = repeatWeeks ?? 1;
  const seriesId = weeks > 1 ? randomUUID() : null;
  const base = { ...data, coachId: data.coachId ?? actor.coachId, teamId: actor.teamId, seriesId };
  const sessions = await db.$transaction(
    Array.from({ length: weeks }, (_, i) =>
      db.trainingSession.create({
        data: {
          ...base,
          startsAt: new Date(data.startsAt.getTime() + i * WEEK_MS),
          endsAt: new Date(data.endsAt.getTime() + i * WEEK_MS),
        },
      }),
    ),
  );
  const first = sessions[0]!;
  await notifyTeam(actor, {
    type: "TRAINING",
    title:
      weeks > 1
        ? `New weekly training: ${first.title} (${weeks} sessions)`
        : `New training: ${first.title}`,
    body: first.location,
    link: `/training/${first.id}`,
  });
  await audit(actor.id, "create", "TrainingSession", first.id, { sessions: weeks });
  return { ...first, sessionsCreated: weeks };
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

/** Deletes one session, or with scope "series" this and all later sessions of its series. */
export async function deleteTraining(actor: Actor, id: string, scope: "one" | "series" = "one") {
  assertCan(actor, "training:manage");
  const t = await getTraining(actor, id);
  if (scope === "series" && t.seriesId) {
    const res = await db.trainingSession.deleteMany({
      where: { teamId: actor.teamId, seriesId: t.seriesId, startsAt: { gte: t.startsAt } },
    });
    await audit(actor.id, "delete_series", "TrainingSession", id, { count: res.count });
    return { deleted: res.count };
  }
  await db.trainingSession.delete({ where: { id } });
  await audit(actor.id, "delete", "TrainingSession", id);
  return { deleted: 1 };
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
      rsvps: { where: { trainingId }, select: { status: true, note: true } },
    },
  });
  return players.map(({ attendance, rsvps, ...p }) => ({
    ...p,
    attendance: attendance[0] ?? null,
    rsvp: rsvps[0] ?? null,
  }));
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

/** A player answers whether they're coming to an upcoming session. */
export async function setRsvp(actor: Actor, trainingId: string, input: unknown) {
  if (!actor.playerId) throw new AppError("BAD_REQUEST", "Only players can RSVP");
  const { status, note } = rsvpSchema.parse(input);
  const t = await getTraining(actor, trainingId);
  if (t.cancelled) throw new AppError("BAD_REQUEST", "This session is cancelled");
  if (t.startsAt.getTime() <= Date.now())
    throw new AppError("BAD_REQUEST", "RSVP has closed for this session");
  const rsvp = await db.rsvp.upsert({
    where: { trainingId_playerId: { trainingId, playerId: actor.playerId } },
    create: { trainingId, playerId: actor.playerId, status, note: note ?? null },
    update: { status, note: note ?? null },
  });
  return rsvp;
}

export async function clearRsvp(actor: Actor, trainingId: string) {
  if (!actor.playerId) throw new AppError("BAD_REQUEST", "Only players can RSVP");
  await getTraining(actor, trainingId);
  await db.rsvp.deleteMany({ where: { trainingId, playerId: actor.playerId } });
}

/**
 * Per-player attendance over a date range (default: last 90 days), limited to
 * the players the actor may see. Only sessions that have started count.
 */
export async function attendanceReport(actor: Actor, params: Record<string, unknown> = {}) {
  const { from, to } = attendanceReportSchema.parse(params);
  const end = to ? new Date(to.getTime() + 24 * 60 * 60 * 1000) : new Date();
  const start = from ?? new Date(end.getTime() - 90 * 24 * 60 * 60 * 1000);
  const sessionWhere: Prisma.TrainingSessionWhereInput = {
    teamId: actor.teamId,
    cancelled: false,
    startsAt: { gte: start, lt: end.getTime() < Date.now() ? end : new Date() },
  };
  const scope = can(actor.role, "attendance:read:all")
    ? playerScope(actor)
    : { id: actor.playerId ?? "__none__" };
  const [sessions, players, groups] = await Promise.all([
    db.trainingSession.count({ where: sessionWhere }),
    db.player.findMany({
      where: { AND: [scope, { status: { not: "ALUMNI" } }] },
      orderBy: [{ jerseyNumber: { sort: "asc", nulls: "last" } }, { fullName: "asc" }],
      select: { id: true, fullName: true, jerseyNumber: true, status: true },
    }),
    db.attendance.groupBy({
      by: ["playerId", "status"],
      where: { training: sessionWhere, player: scope },
      _count: { _all: true },
    }),
  ]);
  const rows = players.map((p) => {
    const c = { PRESENT: 0, LATE: 0, EXCUSED: 0, ABSENT: 0 };
    for (const g of groups) if (g.playerId === p.id) c[g.status] = g._count._all;
    const marked = c.PRESENT + c.LATE + c.EXCUSED + c.ABSENT;
    return {
      player: p,
      ...c,
      marked,
      rate: marked ? Math.round(((c.PRESENT + c.LATE) / marked) * 100) : null,
    };
  });
  return { from: start, to: new Date(end.getTime() - 1), sessions, rows };
}

/** The signed-in player's own recent attendance and RSVPs. */
export async function myAttendance(actor: Actor, take = 20) {
  if (!actor.playerId) return [];
  return db.attendance.findMany({
    where: { playerId: actor.playerId, training: { teamId: actor.teamId } },
    orderBy: { training: { startsAt: "desc" } },
    take,
    select: {
      status: true,
      note: true,
      training: { select: { id: true, title: true, startsAt: true } },
    },
  });
}
