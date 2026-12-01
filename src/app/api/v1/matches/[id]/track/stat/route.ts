import { route } from "@/server/api";
import { recordStat } from "@/server/services/tracker";

export const POST = route<{ id: string }>(async (actor, { params, body }) =>
  recordStat(actor, params.id, await body()),
);
