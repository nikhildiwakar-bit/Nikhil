import { route } from "@/server/api";
import { createUser, listUsers } from "@/server/services/users";

export const GET = route(async (actor, { query }) => listUsers(actor, query));
export const POST = route(async (actor, { body }) => createUser(actor, await body()), {
  status: 201,
});
