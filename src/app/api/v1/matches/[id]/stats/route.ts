import { route } from "@/server/api";
import { getMatchStats, saveMatchStats } from "@/server/services/matches";

type P = { id: string };
export const GET = route<P>(async (actor, { params }) => getMatchStats(actor, params.id));
export const PUT = route<P>(async (actor, { params, body }) =>
  saveMatchStats(actor, params.id, await body()),
);
