import { route } from "@/server/api";
import { getSettings, updateSettings } from "@/server/services/settings";

export const GET = route(async (actor) => getSettings(actor));
export const PATCH = route(async (actor, { body }) => updateSettings(actor, await body()));
