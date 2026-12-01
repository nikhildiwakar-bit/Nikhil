import { route } from "@/server/api";
import { clearRsvp, setRsvp } from "@/server/services/training";

type P = { id: string };
export const PUT = route<P>(async (actor, { params, body }) =>
  setRsvp(actor, params.id, await body()),
);
export const DELETE = route<P>(async (actor, { params }) => clearRsvp(actor, params.id));
