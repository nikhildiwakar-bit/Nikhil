import { route } from "@/server/api";
import { removePlayerPhoto, setPlayerPhoto } from "@/server/services/photos";

type P = { id: string };
export const PUT = route<P>(async (actor, { params, body }) =>
  setPlayerPhoto(actor, params.id, await body()),
);
export const DELETE = route<P>(async (actor, { params }) => removePlayerPhoto(actor, params.id));
