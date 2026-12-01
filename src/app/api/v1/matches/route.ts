import { route } from "@/server/api";
import { createMatch, listMatches } from "@/server/services/matches";

export const GET = route(async (actor, { query }) => listMatches(actor, query));
export const POST = route(async (actor, { body }) => createMatch(actor, await body()), {
  status: 201,
});
