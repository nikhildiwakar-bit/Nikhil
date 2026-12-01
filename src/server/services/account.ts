import "server-only";
import { db } from "@/server/db";
import { AppError } from "@/server/errors";
import type { Actor } from "@/server/auth/actor";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { rateLimit } from "@/server/auth/rate-limit";
import { createSession, invalidateAllUserSessions } from "@/server/auth/session";
import { accountUpdateSchema } from "@/lib/validation/resources";
import { changePasswordSchema } from "@/lib/validation/auth";
import { audit } from "./audit";

/** Signed-in user updates their own display name. */
export async function updateAccount(actor: Actor, input: unknown) {
  const data = accountUpdateSchema.parse(input);
  const user = await db.user.update({
    where: { id: actor.id },
    data,
    select: { id: true, name: true, email: true, emailNotifications: true },
  });
  await audit(actor.id, "update_self", "User", actor.id);
  return user;
}

/**
 * Change password: requires the current password, signs out every session
 * (including other devices) and issues a fresh one for this browser.
 */
export async function changePassword(
  actor: Actor,
  input: unknown,
  meta: { ip: string; userAgent: string | null },
) {
  const { currentPassword, password } = changePasswordSchema.parse(input);
  await rateLimit(`change-password:${actor.id}`, 5, 15 * 60);
  const user = await db.user.findUniqueOrThrow({ where: { id: actor.id } });
  if (!user.passwordHash || !(await verifyPassword(user.passwordHash, currentPassword))) {
    throw new AppError("VALIDATION_ERROR", "Current password is incorrect", {
      currentPassword: ["Incorrect password"],
    });
  }
  await db.user.update({
    where: { id: actor.id },
    data: { passwordHash: await hashPassword(password) },
  });
  await invalidateAllUserSessions(actor.id);
  await audit(actor.id, "password_changed", "User", actor.id);
  return createSession(actor.id, meta);
}
