import { route } from "@/server/api";
import { updateAccount } from "@/server/services/account";

export const PATCH = route(async (actor, { body }) => updateAccount(actor, await body()));
