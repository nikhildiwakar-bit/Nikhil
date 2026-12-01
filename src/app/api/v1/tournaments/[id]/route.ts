import { route } from "@/server/api";
import { deleteTournament, getTournament, updateTournament } from "@/server/services/tournaments";

type P = { id: string };
export const GET = route<P>(async (actor, { params }) => getTournament(actor, params.id));
export const PATCH = route<P>(async (actor, { params, body }) =>
  updateTournament(actor, params.id, await body()),
);
export const DELETE = route<P>(async (actor, { params }) => deleteTournament(actor, params.id));
