import { route } from "@/server/api";
import { deleteMedia, updateMedia } from "@/server/services/media";

type P = { id: string };
export const PATCH = route<P>(async (actor, { params, body }) =>
  updateMedia(actor, params.id, await body()),
);
export const DELETE = route<P>(async (actor, { params }) => deleteMedia(actor, params.id));
