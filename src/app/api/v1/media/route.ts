import { route } from "@/server/api";
import { createMedia, listMedia } from "@/server/services/media";

export const GET = route(async (actor, { query }) => listMedia(actor, query));
export const POST = route(async (actor, { body }) => createMedia(actor, await body()), {
  status: 201,
});
