import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { forbidden, notFound } from "@/server/errors";
import { type Actor, assertCan } from "@/server/auth/actor";
import { can } from "@/server/auth/permissions";
import {
  GENDERS,
  PLAYER_STATUSES,
  POSITIONS,
  playerCreateSchema,
  playerImportSchema,
  playerSelfUpdateSchema,
  playerUpdateSchema,
} from "@/lib/validation/resources";
import { ZodError } from "zod";
import { AppError } from "@/server/errors";
import { sendInvite } from "./auth";
import { assertMailConfigured } from "@/server/mail";
import { isOwnUploadUrl } from "./uploads";
import { audit } from "./audit";
import { parsePagination } from "./pagination";

/** Row-level scope: admins see the roster, coaches their assigned players, players themselves. */
export function playerScope(actor: Actor): Prisma.PlayerWhereInput {
  if (can(actor.role, "players:read:all")) return { teamId: actor.teamId };
  if (can(actor.role, "players:read:assigned"))
    return { teamId: actor.teamId, coaches: { some: { id: actor.coachId ?? "__none__" } } };
  return { teamId: actor.teamId, id: actor.playerId ?? "__none__" };
}

/** Login status of a linked user, without exposing the password hash. */
export function accountState(user: { isActive: boolean; passwordHash: string | null } | null) {
  if (!user) return "NONE" as const;
  if (!user.isActive) return "DEACTIVATED" as const;
  return user.passwordHash ? ("ACTIVE" as const) : ("INVITED" as const);
}

const pick = <T extends string>(values: readonly T[], v: unknown): T | undefined =>
  values.find((x) => x === v);

export async function listPlayers(actor: Actor, params: Record<string, unknown> = {}) {
  const { skip, take, page, pageSize } = parsePagination(params);
  const q = typeof params.q === "string" ? params.q.trim() : "";
  const status = pick(PLAYER_STATUSES, params.status);
  const position = pick(POSITIONS, params.position);
  const gender = pick(GENDERS, params.gender);
  const where: Prisma.PlayerWhereInput = {
    AND: [
      playerScope(actor),
      q ? { fullName: { contains: q, mode: "insensitive" } } : {},
      status ? { status } : {},
      position ? { position } : {},
      gender ? { gender } : {},
    ],
  };
  const orderBy: Prisma.PlayerOrderByWithRelationInput[] =
    params.sort === "name"
      ? [{ fullName: "asc" }]
      : params.sort === "joined"
        ? [{ joinedAt: { sort: "desc", nulls: "last" } }, { fullName: "asc" }]
        : [{ jerseyNumber: { sort: "asc", nulls: "last" } }, { fullName: "asc" }];
  const [items, total] = await db.$transaction([
    db.player.findMany({
      where,
      orderBy,
      skip,
      take,
      include: { user: { select: { id: true, isActive: true, passwordHash: true } } },
    }),
    db.player.count({ where }),
  ]);
  return {
    // Expose only whether a login exists / is pending, never the hash.
    items: items.map(({ user, ...p }) => ({
      ...p,
      account: accountState(user),
    })),
    total,
    page,
    pageSize,
  };
}

export async function getPlayer(actor: Actor, id: string) {
  const player = await db.player.findFirst({
    where: { AND: [playerScope(actor), { id }] },
    include: {
      coaches: { select: { id: true, fullName: true } },
      user: { select: { isActive: true, passwordHash: true } },
    },
  });
  if (!player) throw notFound("Player");
  const { user, ...rest } = player;
  return { ...rest, account: accountState(user) };
}

export async function createPlayer(actor: Actor, input: unknown) {
  assertCan(actor, "players:manage");
  const { createAccount, ...data } = playerCreateSchema.parse(input);
  if (createAccount && !data.email)
    throw new AppError("VALIDATION_ERROR", "E-mail is required to create an account", {
      email: ["Required to create an account"],
    });

  if (createAccount) assertMailConfigured();
  const player = await db.$transaction(async (tx) => {
    let userId: string | undefined;
    if (createAccount && data.email) {
      const user = await tx.user.create({
        data: { teamId: actor.teamId, email: data.email, name: data.fullName, role: "PLAYER" },
      });
      userId = user.id;
    }
    return tx.player.create({ data: { ...data, teamId: actor.teamId, userId } });
  });
  let inviteEmailed: boolean | undefined;
  if (player.userId && data.email)
    inviteEmailed = (
      await sendInvite({ id: player.userId, email: data.email, name: player.fullName })
    ).delivered;
  await audit(actor.id, "create", "Player", player.id);
  return { player, inviteEmailed };
}

export async function updatePlayer(actor: Actor, id: string, input: unknown) {
  // Players may not edit their own records through this API (admin-managed roster).
  assertCan(actor, "players:manage");
  const data = playerUpdateSchema.parse(input);
  const existing = await db.player.findFirst({
    where: { id, teamId: actor.teamId },
    select: { id: true },
  });
  if (!existing) throw notFound("Player");
  const player = await db.player.update({ where: { id }, data });
  await audit(actor.id, "update", "Player", id);
  return player;
}

export async function deletePlayer(actor: Actor, id: string) {
  assertCan(actor, "players:manage");
  const existing = await db.player.findFirst({
    where: { id, teamId: actor.teamId },
    select: { id: true },
  });
  if (!existing) throw notFound("Player");
  await db.player.delete({ where: { id } });
  await audit(actor.id, "delete", "Player", id);
}

/** Career totals for one player (respects player scope). */
export async function getPlayerStats(actor: Actor, id: string) {
  if (actor.role === "PLAYER" && actor.playerId !== id) throw forbidden();
  await getPlayer(actor, id);
  const [totals, matches] = await db.$transaction([
    db.matchStatistic.aggregate({
      where: { playerId: id, played: true },
      _sum: {
        goals: true,
        assists: true,
        blocks: true,
        catches: true,
        turnovers: true,
        pointsPlayed: true,
        oPoints: true,
        dPoints: true,
        hucks: true,
        skies: true,
        drops: true,
      },
      _count: { _all: true },
    }),
    db.matchStatistic.findMany({
      where: { playerId: id },
      include: {
        match: {
          select: {
            id: true,
            opponentName: true,
            startsAt: true,
            ourScore: true,
            theirScore: true,
          },
        },
      },
      orderBy: { match: { startsAt: "desc" } },
      take: 20,
    }),
  ]);
  return {
    matchesPlayed: totals._count._all,
    goals: totals._sum.goals ?? 0,
    assists: totals._sum.assists ?? 0,
    blocks: totals._sum.blocks ?? 0,
    catches: totals._sum.catches ?? 0,
    turnovers: totals._sum.turnovers ?? 0,
    pointsPlayed: totals._sum.pointsPlayed ?? 0,
    oPoints: totals._sum.oPoints ?? 0,
    dPoints: totals._sum.dPoints ?? 0,
    hucks: totals._sum.hucks ?? 0,
    skies: totals._sum.skies ?? 0,
    drops: totals._sum.drops ?? 0,
    recent: matches,
  };
}

/** Give an existing player a login and e-mail them an invitation. */
export async function createPlayerAccount(actor: Actor, id: string) {
  assertCan(actor, "players:manage");
  const player = await db.player.findFirst({ where: { id, teamId: actor.teamId } });
  if (!player) throw notFound("Player");
  if (player.userId) throw new AppError("CONFLICT", "This player already has a login");
  if (!player.email)
    throw new AppError("BAD_REQUEST", "Add an e-mail address to this player first");
  assertMailConfigured();
  const user = await db.$transaction(async (tx) => {
    const u = await tx.user.create({
      data: { teamId: actor.teamId, email: player.email!, name: player.fullName, role: "PLAYER" },
    });
    await tx.player.update({ where: { id }, data: { userId: u.id } });
    return u;
  });
  const mail = await sendInvite(user);
  await audit(actor.id, "create_account", "Player", id);
  return { inviteEmailed: mail.delivered };
}

/** A signed-in player updates their own contact details. */
export async function updateOwnProfile(actor: Actor, input: unknown) {
  if (!actor.playerId)
    throw new AppError("BAD_REQUEST", "Your account isn't linked to a player profile");
  const data = playerSelfUpdateSchema.parse(input);
  if (data.photoUrl && !isOwnUploadUrl(data.photoUrl)) {
    throw new AppError("VALIDATION_ERROR", "Upload a photo instead of pasting a link", {
      photoUrl: ["Upload a photo"],
    });
  }
  const player = await db.player.update({ where: { id: actor.playerId }, data });
  await audit(actor.id, "update_self", "Player", actor.playerId);
  return player;
}

/**
 * Bulk-create players. All rows are validated first; nothing is written unless
 * every row is valid (errors are reported as "rows.<index>.<field>").
 */
export async function importPlayers(actor: Actor, input: unknown) {
  assertCan(actor, "players:manage");
  let rows;
  try {
    rows = playerImportSchema.parse(input).rows;
  } catch (e) {
    if (e instanceof ZodError) {
      const fieldErrors: Record<string, string[]> = {};
      for (const issue of e.issues) {
        const key = issue.path.join(".") || "rows";
        (fieldErrors[key] ??= []).push(issue.message);
      }
      throw new AppError(
        "VALIDATION_ERROR",
        "Some rows are invalid. Nothing was imported.",
        fieldErrors,
      );
    }
    throw e;
  }
  const result = await db.player.createMany({
    data: rows.map((r) => ({ ...r, teamId: actor.teamId })),
  });
  await audit(actor.id, "import", "Player", null, { count: result.count });
  return { imported: result.count };
}
