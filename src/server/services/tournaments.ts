import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { AppError, notFound } from "@/server/errors";
import { type Actor, assertCan } from "@/server/auth/actor";
import {
  tournamentCreateSchema,
  tournamentEntrantSchema,
  tournamentUpdateSchema,
} from "@/lib/validation/resources";
import { audit } from "./audit";
import { parsePagination } from "./pagination";

export async function listTournaments(actor: Actor, params: Record<string, unknown> = {}) {
  assertCan(actor, "tournaments:read");
  const { skip, take, page, pageSize } = parsePagination(params);
  const where: Prisma.TournamentWhereInput = { teamId: actor.teamId };
  const [items, total] = await db.$transaction([
    db.tournament.findMany({
      where,
      orderBy: { startDate: "desc" },
      include: { _count: { select: { matches: true, entrants: true } } },
      skip,
      take,
    }),
    db.tournament.count({ where }),
  ]);
  return { items, total, page, pageSize };
}

export async function getTournament(actor: Actor, id: string) {
  assertCan(actor, "tournaments:read");
  const t = await db.tournament.findFirst({
    where: { id, teamId: actor.teamId },
    include: {
      entrants: { orderBy: [{ pool: "asc" }, { name: "asc" }] },
      matches: { orderBy: { startsAt: "asc" } },
    },
  });
  if (!t) throw notFound("Tournament");
  return t;
}

export async function createTournament(actor: Actor, input: unknown) {
  assertCan(actor, "tournaments:manage");
  const data = tournamentCreateSchema.parse(input);
  const t = await db.tournament.create({ data: { ...data, teamId: actor.teamId } });
  await audit(actor.id, "create", "Tournament", t.id);
  return t;
}

export async function updateTournament(actor: Actor, id: string, input: unknown) {
  assertCan(actor, "tournaments:manage");
  const data = tournamentUpdateSchema.parse(input);
  const existing = await getTournament(actor, id);
  if ((data.endDate ?? existing.endDate) < (data.startDate ?? existing.startDate)) {
    throw new AppError("VALIDATION_ERROR", "End date can't be before start", {
      endDate: ["End date can't be before start"],
    });
  }
  const t = await db.tournament.update({ where: { id }, data });
  await audit(actor.id, "update", "Tournament", id);
  return t;
}

export async function deleteTournament(actor: Actor, id: string) {
  assertCan(actor, "tournaments:manage");
  await getTournament(actor, id);
  await db.tournament.delete({ where: { id } });
  await audit(actor.id, "delete", "Tournament", id);
}

export async function addEntrant(actor: Actor, tournamentId: string, input: unknown) {
  assertCan(actor, "tournaments:manage");
  const data = tournamentEntrantSchema.parse(input);
  await getTournament(actor, tournamentId);
  return db.tournamentTeam.create({ data: { ...data, tournamentId } });
}

export async function removeEntrant(actor: Actor, tournamentId: string, entrantId: string) {
  assertCan(actor, "tournaments:manage");
  await getTournament(actor, tournamentId);
  const res = await db.tournamentTeam.deleteMany({ where: { id: entrantId, tournamentId } });
  if (res.count === 0) throw notFound("Entrant");
}
