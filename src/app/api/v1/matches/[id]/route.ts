import { route } from "@/server/api";
import { deleteMatch, getMatch, updateMatch } from "@/server/services/matches";

type P = { id: string };
export const GET = route<P>(async (actor, { params }) => getMatch(actor, params.id));
export const PATCH = route<P>(async (actor, { params, body }) =>
  updateMatch(actor, params.id, await body()),
);
export const DELETE = route<P>(async (actor, { params }) => deleteMatch(actor, params.id));
