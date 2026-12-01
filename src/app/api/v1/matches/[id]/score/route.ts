import { route } from "@/server/api";
import { scoreMatch } from "@/server/services/matches";

export const POST = route<{ id: string }>(async (actor, { params, body }) =>
  scoreMatch(actor, params.id, await body()),
);
