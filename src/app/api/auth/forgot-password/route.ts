import { publicRoute } from "@/server/api";
import { requestPasswordReset } from "@/server/services/auth";

// Same response whether or not the account exists (no user enumeration).
export const POST = publicRoute(async ({ body, client }) => {
  await requestPasswordReset(await body(), client);
  return { message: "If an account exists for that e-mail, a reset link has been sent." };
});
