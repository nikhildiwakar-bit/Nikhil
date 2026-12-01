import "server-only";
import { z } from "zod";
import { db } from "@/server/db";
import { AppError, forbidden, notFound } from "@/server/errors";
import type { Actor } from "@/server/auth/actor";
import { can } from "@/server/auth/permissions";
import { audit } from "./audit";

/**
 * Player photos live in the database (no external storage needed). The
 * browser shrinks the image to ≤512 px first, so each is ~50–150 KB.
 * The bytes are checked to really be a JPEG, PNG or WebP image.
 */
const MAX_BYTES = 600 * 1024;
const schema = z.object({ dataUrl: z.string().max(900_000) });

function sniff(buf: Buffer): string | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (
    buf.length > 8 &&
    buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return "image/png";
  if (
    buf.length > 12 &&
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  )
    return "image/webp";
  return null;
}

const PHOTO_URL = /^\/api\/v1\/photos\/([a-z0-9]+)$/;

async function loadPlayerForPhoto(actor: Actor, playerId: string) {
  const player = await db.player.findFirst({ where: { id: playerId, teamId: actor.teamId } });
  if (!player) throw notFound("Player");
  if (!can(actor.role, "players:manage") && actor.playerId !== playerId) throw forbidden();
  return player;
}

async function removeStored(teamId: string, photoUrl: string | null) {
  const id = photoUrl ? PHOTO_URL.exec(photoUrl)?.[1] : undefined;
  if (id) await db.photo.deleteMany({ where: { id, teamId } });
}

export async function setPlayerPhoto(actor: Actor, playerId: string, input: unknown) {
  const player = await loadPlayerForPhoto(actor, playerId);
  const { dataUrl } = schema.parse(input);
  const m = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) throw new AppError("VALIDATION_ERROR", "Choose a JPEG, PNG or WebP image");
  const buf = Buffer.from(m[1]!, "base64");
  if (buf.length > MAX_BYTES) throw new AppError("VALIDATION_ERROR", "Image is too large");
  const mime = sniff(buf);
  if (!mime) throw new AppError("VALIDATION_ERROR", "That file isn't a valid image");
  const photo = await db.photo.create({ data: { teamId: actor.teamId, mime, data: buf } });
  const updated = await db.player.update({
    where: { id: playerId },
    data: { photoUrl: `/api/v1/photos/${photo.id}` },
  });
  await removeStored(actor.teamId, player.photoUrl);
  await audit(actor.id, "set_photo", "Player", playerId);
  return updated;
}

export async function removePlayerPhoto(actor: Actor, playerId: string) {
  const player = await loadPlayerForPhoto(actor, playerId);
  await db.player.update({ where: { id: playerId }, data: { photoUrl: null } });
  await removeStored(actor.teamId, player.photoUrl);
  await audit(actor.id, "remove_photo", "Player", playerId);
}

export async function getPhoto(actor: Actor, id: string) {
  const p = await db.photo.findFirst({ where: { id, teamId: actor.teamId } });
  if (!p) throw notFound("Photo");
  return p;
}
