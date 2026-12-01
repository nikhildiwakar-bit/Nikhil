import { route } from "@/server/api";
import { deleteCoach, getCoach, updateCoach } from "@/server/services/coaches";

type P = { id: string };
export const GET = route<P>(async (actor, { params }) => getCoach(actor, params.id));
export const PATCH = route<P>(async (actor, { params, body }) =>
  updateCoach(actor, params.id, await body()),
);
export const DELETE = route<P>(async (actor, { params }) => deleteCoach(actor, params.id));
