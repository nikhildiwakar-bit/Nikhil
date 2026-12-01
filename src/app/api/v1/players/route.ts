import { route } from "@/server/api";
import { createPlayer, listPlayers } from "@/server/services/players";

export const GET = route(async (actor, { query }) => listPlayers(actor, query));
export const POST = route(async (actor, { body }) => createPlayer(actor, await body()), {
  status: 201,
});
