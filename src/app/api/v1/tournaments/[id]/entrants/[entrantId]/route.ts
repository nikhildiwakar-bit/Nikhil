import { route } from "@/server/api";
import { removeEntrant } from "@/server/services/tournaments";

export const DELETE = route<{ id: string; entrantId: string }>(async (actor, { params }) =>
  removeEntrant(actor, params.id, params.entrantId),
);
