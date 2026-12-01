import { route } from "@/server/api";
import { attendanceReport } from "@/server/services/training";

export const GET = route(async (actor, { query }) => attendanceReport(actor, query));
