import { route } from "@/server/api";
import { importPlayers } from "@/server/services/players";

export const POST = route(async (actor, { body }) => importPlayers(actor, await body()), {
  status: 201,
});
