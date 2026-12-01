import { route } from "@/server/api";
import { performanceStats } from "@/server/services/performance";

export const GET = route(async (actor, { query }) => performanceStats(actor, query));
