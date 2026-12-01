import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { serverEnv } from "@/server/env";
import { AppError, forbidden } from "@/server/errors";
import { type Actor, assertCan } from "@/server/auth/actor";
import { can } from "@/server/auth/permissions";
import { rateLimit } from "@/server/auth/rate-limit";

/**
 * Direct-to-Cloudinary signed uploads. The browser asks us for a short-lived
 * signature for a fixed folder and file-type list, uploads straight to
 * Cloudinary (our server never handles the bytes), then saves the returned
 * https URL through the normal media/player APIs. The API secret never leaves
 * the server.
 */
export function uploadsEnabled() {
  return Boolean(
    serverEnv.CLOUDINARY_CLOUD_NAME &&
    serverEnv.CLOUDINARY_API_KEY &&
    serverEnv.CLOUDINARY_API_SECRET,
  );
}

/** True if a URL points at this team's Cloudinary account. */
export function isOwnUploadUrl(url: string) {
  return (
    uploadsEnabled() &&
    url.startsWith(`https://res.cloudinary.com/${serverEnv.CLOUDINARY_CLOUD_NAME}/`)
  );
}

/** Cloudinary signature: SHA-1 of the sorted params joined with & plus the secret. */
export function cloudinarySignature(params: Record<string, string | number>, secret: string) {
  const toSign = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return createHash("sha1")
    .update(toSign + secret)
    .digest("hex");
}

const FORMATS = {
  media: "jpg,jpeg,png,webp,heic,gif,mp4,mov,webm",
  avatar: "jpg,jpeg,png,webp,heic",
} as const;

const signSchema = z.object({
  purpose: z.enum(["media", "avatar"]),
  playerId: z.string().max(64).optional(),
});

export async function signUpload(actor: Actor, input: unknown) {
  const { purpose, playerId } = signSchema.parse(input);
  if (purpose === "media") assertCan(actor, "media:create");
  else if (!(can(actor.role, "players:manage") || (playerId && playerId === actor.playerId)))
    throw forbidden();
  if (!uploadsEnabled()) {
    throw new AppError(
      "CONFIG_ERROR",
      "File uploads aren't set up yet (Cloudinary). Paste a link instead.",
    );
  }
  await rateLimit(`upload-sign:${actor.id}`, 30, 10 * 60);
  const params = {
    allowed_formats: FORMATS[purpose],
    folder: `jumbish/${purpose === "media" ? "media" : "avatars"}`,
    timestamp: Math.floor(Date.now() / 1000),
  };
  return {
    ...params,
    signature: cloudinarySignature(params, serverEnv.CLOUDINARY_API_SECRET!),
    apiKey: serverEnv.CLOUDINARY_API_KEY!,
    uploadUrl: `https://api.cloudinary.com/v1_1/${serverEnv.CLOUDINARY_CLOUD_NAME}/auto/upload`,
    maxBytes: purpose === "media" ? 100 * 1024 * 1024 : 10 * 1024 * 1024,
  };
}
