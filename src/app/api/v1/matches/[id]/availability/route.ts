import { route } from "@/server/api";
import {
  clearAvailability,
  getMatchAvailability,
  setAvailability,
} from "@/server/services/matches";

type P = { id: string };
export const GET = route<P>(async (actor, { params }) => getMatchAvailability(actor, params.id));
export const PUT = route<P>(async (actor, { params, body }) =>
  setAvailability(actor, params.id, await body()),
);
export const DELETE = route<P>(async (actor, { params }) => clearAvailability(actor, params.id));
