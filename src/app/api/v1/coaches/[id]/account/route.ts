import { route } from "@/server/api";
import { createCoachAccount } from "@/server/services/coaches";

export const POST = route<{ id: string }>(
  async (actor, { params }) => createCoachAccount(actor, params.id),
  { status: 201 },
);
