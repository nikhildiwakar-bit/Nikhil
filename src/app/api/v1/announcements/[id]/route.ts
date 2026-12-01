import { route } from "@/server/api";
import {
  deleteAnnouncement,
  getAnnouncement,
  updateAnnouncement,
} from "@/server/services/announcements";

type P = { id: string };
export const GET = route<P>(async (actor, { params }) => getAnnouncement(actor, params.id));
export const PATCH = route<P>(async (actor, { params, body }) =>
  updateAnnouncement(actor, params.id, await body()),
);
export const DELETE = route<P>(async (actor, { params }) => deleteAnnouncement(actor, params.id));
