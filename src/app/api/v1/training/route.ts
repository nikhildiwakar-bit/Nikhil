import { route } from "@/server/api";
import { createTraining, listTrainings } from "@/server/services/training";

export const GET = route(async (actor, { query }) => listTrainings(actor, query));
export const POST = route(async (actor, { body }) => createTraining(actor, await body()), {
  status: 201,
});
