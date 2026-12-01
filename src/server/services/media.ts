import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { AppError, forbidden, notFound } from "@/server/errors";
import { type Actor, assertCan } from "@/server/auth/actor";
import { can } from "@/server/auth/permissions";
import { mediaCreateSchema, mediaUpdateSchema } from "@/lib/validation/resources";
import { audit } from "./audit";
import { parsePagination } from "./pagination";

/**
 * Media records reference hosted URLs. Direct file upload (Cloudinary signed
 * uploads) is added in Phase 8 once credentials are provided.
 */
export async function listMedia(actor: Actor, params: Record<string, unknown> = {}) {
  assertCan(actor, "media:read");
  const { skip, take, page, pageSize } = parsePagination(params);
  const isManager = can(actor.role, "media:manage");
  const pending = params.pending === "true" && isManager;
  const type = params.type === "PHOTO" || params.type === "VIDEO" ? params.type : undefined;
  const where: Prisma.MediaWhereInput = {
    teamId: actor.teamId,
    ...(type && { type }),
    ...(typeof params.tournamentId === "string" &&
      params.tournamentId && { tournamentId: params.tournamentId }),
    ...(typeof params.matchId === "string" && params.matchId && { matchId: params.matchId }),
    // Non-managers see approved items plus their own pending ones.
    ...(pending
      ? { approved: false }
      : isManager
        ? {}
        : { OR: [{ approved: true }, { uploaderId: actor.id }] }),
  };
  const [items, total] = await db.$transaction([
    db.media.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: { uploader: { select: { id: true, name: true } } },
      skip,
      take,
    }),
    db.media.count({ where }),
  ]);
  return { items, total, page, pageSize };
}

export async function createMedia(actor: Actor, input: unknown) {
  assertCan(actor, "media:create");
  const data = mediaCreateSchema.parse(input);
  if (
    data.matchId &&
    !(await db.match.count({ where: { id: data.matchId, teamId: actor.teamId } }))
  )
    throw new AppError("BAD_REQUEST", "Match not found");
  if (
    data.tournamentId &&
    !(await db.tournament.count({ where: { id: data.tournamentId, teamId: actor.teamId } }))
  )
    throw new AppError("BAD_REQUEST", "Tournament not found");
  const m = await db.media.create({
    data: {
      ...data,
      teamId: actor.teamId,
      uploaderId: actor.id,
      approved: can(actor.role, "media:manage"),
    },
  });
  await audit(actor.id, "create", "Media", m.id);
  return m;
}

export async function updateMedia(actor: Actor, id: string, input: unknown) {
  const data = mediaUpdateSchema.parse(input);
  const m = await db.media.findFirst({ where: { id, teamId: actor.teamId } });
  if (!m) throw notFound("Media");
  const isManager = can(actor.role, "media:manage");
  if (data.approved !== undefined && !isManager) throw forbidden("Only admins can approve media");
  if (!isManager && m.uploaderId !== actor.id) throw forbidden();
  const updated = await db.media.update({ where: { id }, data });
  await audit(actor.id, "update", "Media", id);
  return updated;
}

export async function deleteMedia(actor: Actor, id: string) {
  const m = await db.media.findFirst({ where: { id, teamId: actor.teamId } });
  if (!m) throw notFound("Media");
  if (!can(actor.role, "media:manage") && m.uploaderId !== actor.id) throw forbidden();
  await db.media.delete({ where: { id } });
  await audit(actor.id, "delete", "Media", id);
}
