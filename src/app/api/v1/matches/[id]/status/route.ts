import { route } from "@/server/api";
import { setMatchStatus } from "@/server/services/matches";

export const POST = route<{ id: string }>(async (actor, { params, body }) =>
  setMatchStatus(actor, params.id, await body()),
);
