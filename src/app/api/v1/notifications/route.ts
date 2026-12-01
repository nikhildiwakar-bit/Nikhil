import { route } from "@/server/api";
import { listNotifications } from "@/server/services/notifications";

export const GET = route(async (actor, { query }) => listNotifications(actor, query));
