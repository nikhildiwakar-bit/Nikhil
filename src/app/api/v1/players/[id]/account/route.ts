import { route } from "@/server/api";
import { createPlayerAccount } from "@/server/services/players";

export const POST = route<{ id: string }>(
  async (actor, { params }) => createPlayerAccount(actor, params.id),
  { status: 201 },
);
