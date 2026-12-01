import { route } from "@/server/api";
import { resendInvite } from "@/server/services/users";

export const POST = route<{ id: string }>(async (actor, { params }) =>
  resendInvite(actor, params.id),
);
