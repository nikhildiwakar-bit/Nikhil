import { publicRoute } from "@/server/api";
import { login } from "@/server/services/auth";
import { setSessionCookie } from "@/server/auth/session";
import { homePathForRole } from "@/lib/routes";

export const POST = publicRoute(async ({ body, client }) => {
  const { user, token, expiresAt } = await login(await body(), client);
  await setSessionCookie(token, expiresAt);
  return {
    user: { id: user.id, name: user.name, role: user.role },
    redirectTo: homePathForRole(user.role),
  };
});
