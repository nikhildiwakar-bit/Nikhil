import { route } from "@/server/api";
import { createCoach, listCoaches } from "@/server/services/coaches";

export const GET = route(async (actor) => listCoaches(actor));
export const POST = route(async (actor, { body }) => createCoach(actor, await body()), {
  status: 201,
});
