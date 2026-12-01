import { route } from "@/server/api";
import { markAllRead } from "@/server/services/notifications";

export const POST = route(async (actor) => markAllRead(actor));
