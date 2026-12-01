import { route } from "@/server/api";
import { getPlayerStats } from "@/server/services/players";

export const GET = route<{ id: string }>(async (actor, { params }) =>
  getPlayerStats(actor, params.id),
);
