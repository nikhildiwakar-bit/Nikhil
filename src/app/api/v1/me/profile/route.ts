import { route } from "@/server/api";
import { updateOwnProfile } from "@/server/services/players";

export const PATCH = route(async (actor, { body }) => updateOwnProfile(actor, await body()));
