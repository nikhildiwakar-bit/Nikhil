import { route } from "@/server/api";
import { deletePlayer, getPlayer, updatePlayer } from "@/server/services/players";

type P = { id: string };
export const GET = route<P>(async (actor, { params }) => getPlayer(actor, params.id));
export const PATCH = route<P>(async (actor, { params, body }) =>
  updatePlayer(actor, params.id, await body()),
);
export const DELETE = route<P>(async (actor, { params }) => deletePlayer(actor, params.id));
