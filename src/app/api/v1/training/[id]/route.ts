import { route } from "@/server/api";
import { deleteTraining, getTraining, updateTraining } from "@/server/services/training";

type P = { id: string };
export const GET = route<P>(async (actor, { params }) => getTraining(actor, params.id));
export const PATCH = route<P>(async (actor, { params, body }) =>
  updateTraining(actor, params.id, await body()),
);
export const DELETE = route<P>(async (actor, { params, query }) =>
  deleteTraining(actor, params.id, query.scope === "series" ? "series" : "one"),
);
