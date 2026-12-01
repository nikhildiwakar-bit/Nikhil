import { route } from "@/server/api";
import { recordPoint } from "@/server/services/tracker";

export const POST = route<{ id: string }>(async (actor, { params, body }) =>
  recordPoint(actor, params.id, await body()),
);
