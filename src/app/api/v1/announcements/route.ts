import { route } from "@/server/api";
import { createAnnouncement, listAnnouncements } from "@/server/services/announcements";

export const GET = route(async (actor, { query }) => listAnnouncements(actor, query));
export const POST = route(async (actor, { body }) => createAnnouncement(actor, await body()), {
  status: 201,
});
