import { route } from "@/server/api";
import { createTournament, listTournaments } from "@/server/services/tournaments";

export const GET = route(async (actor, { query }) => listTournaments(actor, query));
export const POST = route(async (actor, { body }) => createTournament(actor, await body()), {
  status: 201,
});
