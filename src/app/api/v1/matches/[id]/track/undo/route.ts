import { route } from "@/server/api";
import { undoLast } from "@/server/services/tracker";

export const POST = route<{ id: string }>(async (actor, { params }) => undoLast(actor, params.id));
