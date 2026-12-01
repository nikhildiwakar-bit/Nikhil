import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { AppError, forbidden, notFound } from "@/server/errors";
import { type Actor, assertCan } from "@/server/auth/actor";
import { canManageRole } from "@/server/auth/permissions";
import { invalidateAllUserSessions } from "@/server/auth/session";
import { userCreateSchema, userUpdateSchema } from "@/lib/validation/resources";
import { sendInvite } from "./auth";
import { assertMailConfigured } from "@/server/mail";
import { audit } from "./audit";
import { parsePagination } from "./pagination";

export const publicUserSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
  passwordHash: false,
} satisfies Prisma.UserSelect;

export async function listUsers(actor: Actor, params: Record<string, unknown> = {}) {
  assertCan(actor, "users:read");
  const { skip, take, page, pageSize } = parsePagination(params);
  const q = typeof params.q === "string" ? params.q.trim() : "";
  const where: Prisma.UserWhereInput = {
    teamId: actor.teamId,
    ...(q && {
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
      ],
    }),
  };
  const [items, total] = await db.$transaction([
    db.user.findMany({
      where,
      select: { ...publicUserSelect, passwordHash: true },
      orderBy: [{ role: "asc" }, { name: "asc" }],
      skip,
      take,
    }),
    db.user.count({ where }),
  ]);
  // Expose only whether a password is set (invite pending), never the hash.
  return {
    items: items.map(({ passwordHash, ...u }) => ({ ...u, invitePending: !passwordHash })),
    total,
    page,
    pageSize,
  };
}

async function loadManageable(actor: Actor, id: string) {
  const user = await db.user.findFirst({ where: { id, teamId: actor.teamId } });
  if (!user) throw notFound("User");
  if (!canManageRole(actor.role, user.role)) throw forbidden("You can't manage this user");
  return user;
}

export async function getUser(actor: Actor, id: string) {
  if (id !== actor.id) assertCan(actor, "users:read");
  const user = await db.user.findFirst({
    where: { id, teamId: actor.teamId },
    select: publicUserSelect,
  });
  if (!user) throw notFound("User");
  return user;
}

export async function createUser(actor: Actor, input: unknown) {
  assertCan(actor, "users:manage");
  const data = userCreateSchema.parse(input);
  if (!canManageRole(actor.role, data.role))
    throw forbidden("You can't create users with that role");
  assertMailConfigured();
  const user = await db.user.create({
    data: { ...data, teamId: actor.teamId },
    select: publicUserSelect,
  });
  const mail = await sendInvite(user);
  await audit(actor.id, "create", "User", user.id, { role: user.role });
  return { user, inviteEmailed: mail.delivered };
}

export async function updateUser(actor: Actor, id: string, input: unknown) {
  assertCan(actor, "users:manage");
  const data = userUpdateSchema.parse(input);
  const target = await loadManageable(actor, id);
  if (data.role && !canManageRole(actor.role, data.role))
    throw forbidden("You can't assign that role");
  if (id === actor.id && (data.role || data.isActive === false)) {
    throw new AppError("BAD_REQUEST", "You can't change your own role or deactivate yourself");
  }
  if (
    target.role === "SUPER_ADMIN" &&
    ((data.role && data.role !== "SUPER_ADMIN") || data.isActive === false)
  ) {
    const others = await db.user.count({
      where: { teamId: actor.teamId, role: "SUPER_ADMIN", isActive: true, id: { not: id } },
    });
    if (others === 0)
      throw new AppError("BAD_REQUEST", "At least one active Super Admin is required");
  }
  const user = await db.user.update({ where: { id }, data, select: publicUserSelect });
  if (data.isActive === false || (data.role && data.role !== target.role))
    await invalidateAllUserSessions(id);
  await audit(actor.id, "update", "User", id, data as Prisma.InputJsonValue);
  return user;
}

export async function deleteUser(actor: Actor, id: string) {
  assertCan(actor, "users:manage");
  if (id === actor.id) throw new AppError("BAD_REQUEST", "You can't delete your own account");
  const target = await loadManageable(actor, id);
  if (target.role === "SUPER_ADMIN") {
    const others = await db.user.count({
      where: { teamId: actor.teamId, role: "SUPER_ADMIN", id: { not: id } },
    });
    if (others === 0) throw new AppError("BAD_REQUEST", "At least one Super Admin is required");
  }
  await db.user.delete({ where: { id } });
  await audit(actor.id, "delete", "User", id);
}

export async function resendInvite(actor: Actor, id: string) {
  assertCan(actor, "users:manage");
  const user = await loadManageable(actor, id);
  if (user.passwordHash) throw new AppError("BAD_REQUEST", "This user has already set a password");
  const mail = await sendInvite(user);
  await audit(actor.id, "invite_resent", "User", id);
  return { inviteEmailed: mail.delivered };
}
