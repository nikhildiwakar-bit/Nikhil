import { route } from "@/server/api";
import { trackerState } from "@/server/services/tracker";

export const GET = route<{ id: string }>(async (actor, { params }) =>
  trackerState(actor, params.id),
);
