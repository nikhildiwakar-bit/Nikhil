import { publicRoute } from "@/server/api";
import { resetPassword } from "@/server/services/auth";
import { setSessionCookie } from "@/server/auth/session";
import { homePathForRole } from "@/lib/routes";

export const POST = publicRoute(async ({ body, client }) => {
  const { user, token, expiresAt } = await resetPassword(await body(), client);
  await setSessionCookie(token, expiresAt);
  return { redirectTo: homePathForRole(user.role) };
});
