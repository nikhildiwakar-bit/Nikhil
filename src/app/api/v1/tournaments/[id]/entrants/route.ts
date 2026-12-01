import { route } from "@/server/api";
import { addEntrant } from "@/server/services/tournaments";

export const POST = route<{ id: string }>(
  async (actor, { params, body }) => addEntrant(actor, params.id, await body()),
  { status: 201 },
);
