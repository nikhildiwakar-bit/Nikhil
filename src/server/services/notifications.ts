import "server-only";
import type { NotificationType } from "@prisma/client";
import { db } from "@/server/db";
import { notFound } from "@/server/errors";
import type { Actor } from "@/server/auth/actor";
import { parsePagination } from "./pagination";

/** Fan out an in-app notification to every active team member except the actor. */
export async function notifyTeam(
  actor: Actor,
  n: { type: NotificationType; title: string; body?: string | null; link?: string },
) {
  const users = await db.user.findMany({
    where: { teamId: actor.teamId, isActive: true, id: { not: actor.id } },
    select: { id: true },
  });
  if (users.length === 0) return;
  await db.notification.createMany({
    data: users.map((u) => ({
      userId: u.id,
      type: n.type,
      title: n.title.slice(0, 160),
      body: n.body?.slice(0, 1000) ?? null,
      link: n.link ?? null,
    })),
  });
}

export async function listNotifications(actor: Actor, params: Record<string, unknown> = {}) {
  const { skip, take, page, pageSize } = parsePagination(params);
  const unreadOnly = params.unread === "true";
  const where = { userId: actor.id, ...(unreadOnly && { readAt: null }) };
  const [items, total, unread] = await db.$transaction([
    db.notification.findMany({ where, orderBy: { createdAt: "desc" }, skip, take }),
    db.notification.count({ where }),
    db.notification.count({ where: { userId: actor.id, readAt: null } }),
  ]);
  return { items, total, page, pageSize, unread };
}

export async function unreadCount(actor: Actor) {
  return db.notification.count({ where: { userId: actor.id, readAt: null } });
}

export async function markRead(actor: Actor, id: string) {
  const res = await db.notification.updateMany({
    where: { id, userId: actor.id },
    data: { readAt: new Date() },
  });
  if (res.count === 0) throw notFound("Notification");
}

export async function markAllRead(actor: Actor) {
  const res = await db.notification.updateMany({
    where: { userId: actor.id, readAt: null },
    data: { readAt: new Date() },
  });
  return { updated: res.count };
}

export async function deleteNotification(actor: Actor, id: string) {
  const res = await db.notification.deleteMany({ where: { id, userId: actor.id } });
  if (res.count === 0) throw notFound("Notification");
}
