import { route } from "@/server/api";
import { assignPlayers } from "@/server/services/coaches";

export const PUT = route<{ id: string }>(async (actor, { params, body }) =>
  assignPlayers(actor, params.id, await body()),
);
