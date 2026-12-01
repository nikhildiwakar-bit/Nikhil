import { route } from "@/server/api";
import { signUpload } from "@/server/services/uploads";

export const POST = route(async (actor, { body }) => signUpload(actor, await body()));
