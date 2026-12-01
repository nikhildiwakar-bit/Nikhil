import "server-only";
import { db } from "@/server/db";
import { notFound } from "@/server/errors";
import { type Actor, assertCan } from "@/server/auth/actor";
import { announcementCreateSchema, announcementUpdateSchema } from "@/lib/validation/resources";
import { audit } from "./audit";
import { notifyTeam } from "./notifications";
import { parsePagination } from "./pagination";

export async function listAnnouncements(actor: Actor, params: Record<string, unknown> = {}) {
  assertCan(actor, "announcements:read");
  const { skip, take, page, pageSize } = parsePagination(params);
  const where = { teamId: actor.teamId };
  const [items, total] = await db.$transaction([
    db.announcement.findMany({
      where,
      orderBy: [{ pinned: "desc" }, { createdAt: "desc" }],
      include: { author: { select: { id: true, name: true } } },
      skip,
      take,
    }),
    db.announcement.count({ where }),
  ]);
  return { items, total, page, pageSize };
}

export async function getAnnouncement(actor: Actor, id: string) {
  assertCan(actor, "announcements:read");
  const a = await db.announcement.findFirst({
    where: { id, teamId: actor.teamId },
    include: { author: { select: { id: true, name: true } } },
  });
  if (!a) throw notFound("Announcement");
  return a;
}

export async function createAnnouncement(actor: Actor, input: unknown) {
  assertCan(actor, "announcements:manage");
  const data = announcementCreateSchema.parse(input);
  const a = await db.announcement.create({
    data: { ...data, teamId: actor.teamId, authorId: actor.id },
  });
  await notifyTeam(actor, {
    type: "ANNOUNCEMENT",
    title: a.title,
    body: a.body.slice(0, 200),
    link: `/announcements#${a.id}`,
  });
  await audit(actor.id, "create", "Announcement", a.id);
  return a;
}

export async function updateAnnouncement(actor: Actor, id: string, input: unknown) {
  assertCan(actor, "announcements:manage");
  const data = announcementUpdateSchema.parse(input);
  await getAnnouncement(actor, id);
  const a = await db.announcement.update({ where: { id }, data });
  await audit(actor.id, "update", "Announcement", id);
  return a;
}

export async function deleteAnnouncement(actor: Actor, id: string) {
  assertCan(actor, "announcements:manage");
  await getAnnouncement(actor, id);
  await db.announcement.delete({ where: { id } });
  await audit(actor.id, "delete", "Announcement", id);
}
