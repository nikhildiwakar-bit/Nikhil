import { route } from "@/server/api";
import { deleteNotification, markRead } from "@/server/services/notifications";

type P = { id: string };
export const PATCH = route<P>(async (actor, { params }) => markRead(actor, params.id));
export const DELETE = route<P>(async (actor, { params }) => deleteNotification(actor, params.id));
