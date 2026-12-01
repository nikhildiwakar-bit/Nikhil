import "server-only";
import type { AuthTokenType } from "@prisma/client";
import { db } from "@/server/db";
import { AppError } from "@/server/errors";
import { serverEnv } from "@/server/env";
import { forgotPasswordSchema, loginSchema, resetPasswordSchema } from "@/lib/validation/auth";
import { burnPasswordCheck, hashPassword, verifyPassword } from "@/server/auth/password";
import { generateToken, sha256 } from "@/server/auth/crypto";
import { clearRateLimit, rateLimit } from "@/server/auth/rate-limit";
import { createSession, invalidateAllUserSessions } from "@/server/auth/session";
import { sendMail } from "@/server/mail";
import { audit } from "./audit";

const TOKEN_TTL: Record<AuthTokenType, number> = {
  PASSWORD_RESET: 60 * 60 * 1000, // 1 hour
  INVITE: 7 * 24 * 60 * 60 * 1000, // 7 days
};

type ClientMeta = { ip: string; userAgent: string | null };

export async function login(input: unknown, meta: ClientMeta) {
  const { email, password } = loginSchema.parse(input);
  // Two limits: per account (stops targeted guessing) and per IP (stops spraying).
  await rateLimit(`login:ip:${meta.ip}`, 30, 15 * 60);
  await rateLimit(`login:email:${email}`, 5, 15 * 60);

  const user = await db.user.findUnique({ where: { email } });
  if (!user || !user.passwordHash) {
    await burnPasswordCheck(password);
    throw new AppError("UNAUTHENTICATED", "Incorrect e-mail or password");
  }
  const ok = await verifyPassword(user.passwordHash, password);
  if (!ok) throw new AppError("UNAUTHENTICATED", "Incorrect e-mail or password");
  if (!user.isActive)
    throw new AppError("FORBIDDEN", "This account has been deactivated. Contact your team admin.");

  await clearRateLimit(`login:email:${email}`);
  const session = await createSession(user.id, meta);
  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await audit(user.id, "login", "User", user.id);
  return { user, ...session };
}

async function issueToken(userId: string, type: AuthTokenType) {
  // Only the newest token of a type stays valid.
  await db.authToken.updateMany({
    where: { userId, type, usedAt: null },
    data: { usedAt: new Date() },
  });
  const token = generateToken();
  await db.authToken.create({
    data: {
      userId,
      type,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + TOKEN_TTL[type]),
    },
  });
  return token;
}

export async function sendInvite(user: { id: string; email: string; name: string }) {
  const token = await issueToken(user.id, "INVITE");
  const link = `${serverEnv.APP_URL}/reset-password?token=${token}&invite=1`;
  return sendMail({
    to: user.email,
    subject: "You're invited to JUMBISH",
    text: `Hi ${user.name},\n\nAn account has been created for you on the JUMBISH team platform.\nSet your password here (valid for 7 days):\n\n${link}\n\nIf you weren't expecting this, you can ignore this e-mail.`,
  });
}

/** Always resolves the same way whether or not the e-mail exists. */
export async function requestPasswordReset(input: unknown, meta: ClientMeta) {
  const { email } = forgotPasswordSchema.parse(input);
  await rateLimit(`forgot:ip:${meta.ip}`, 10, 60 * 60);
  await rateLimit(`forgot:email:${email}`, 3, 60 * 60);
  const user = await db.user.findUnique({ where: { email } });
  if (!user || !user.isActive) return;
  const token = await issueToken(user.id, "PASSWORD_RESET");
  const link = `${serverEnv.APP_URL}/reset-password?token=${token}`;
  await sendMail({
    to: user.email,
    subject: "Reset your JUMBISH password",
    text: `Hi ${user.name},\n\nUse this link to reset your password (valid for 1 hour):\n\n${link}\n\nIf you didn't request this, you can ignore this e-mail.`,
  });
  await audit(user.id, "password_reset_requested", "User", user.id);
}

/** Consumes a reset or invite token, sets the password and signs out other sessions. */
export async function resetPassword(input: unknown, meta: ClientMeta) {
  const { token, password } = resetPasswordSchema.parse(input);
  await rateLimit(`reset:ip:${meta.ip}`, 20, 60 * 60);
  const record = await db.authToken.findUnique({
    where: { tokenHash: sha256(token) },
    include: { user: true },
  });
  if (!record || record.usedAt || record.expiresAt <= new Date() || !record.user.isActive) {
    throw new AppError("BAD_REQUEST", "This link is invalid or has expired. Request a new one.");
  }
  const passwordHash = await hashPassword(password);
  await db.$transaction([
    db.authToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
    db.user.update({ where: { id: record.userId }, data: { passwordHash } }),
  ]);
  await invalidateAllUserSessions(record.userId);
  await audit(
    record.userId,
    record.type === "INVITE" ? "invite_accepted" : "password_reset",
    "User",
    record.userId,
  );
  const session = await createSession(record.userId, meta);
  return { user: record.user, ...session };
}
