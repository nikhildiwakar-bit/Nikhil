import { route } from "@/server/api";
import { getAttendance, saveAttendance } from "@/server/services/training";

type P = { id: string };
export const GET = route<P>(async (actor, { params }) => getAttendance(actor, params.id));
export const PUT = route<P>(async (actor, { params, body }) =>
  saveAttendance(actor, params.id, await body()),
);
