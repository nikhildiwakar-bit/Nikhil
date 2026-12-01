import { route } from "@/server/api";
import { teamStats } from "@/server/services/matches";

export const GET = route(async (actor) => teamStats(actor));
