import { route } from "@/server/api";
import { attendanceTrend, resultsTrend } from "@/server/services/analytics";

export const GET = route(async (actor) => {
  const [results, attendance] = await Promise.all([resultsTrend(actor), attendanceTrend(actor)]);
  return { results, attendance };
});
