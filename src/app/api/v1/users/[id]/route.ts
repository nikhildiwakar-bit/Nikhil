import { route } from "@/server/api";
import { deleteUser, getUser, updateUser } from "@/server/services/users";

type P = { id: string };
export const GET = route<P>(async (actor, { params }) => getUser(actor, params.id));
export const PATCH = route<P>(async (actor, { params, body }) =>
  updateUser(actor, params.id, await body()),
);
export const DELETE = route<P>(async (actor, { params }) => deleteUser(actor, params.id));
