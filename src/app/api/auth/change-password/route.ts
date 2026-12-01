import { route } from "@/server/api";
import { changePassword } from "@/server/services/account";
import { setSessionCookie } from "@/server/auth/session";

export const POST = route(async (actor, { body, client }) => {
  const { token, expiresAt } = await changePassword(actor, await body(), client);
  await setSessionCookie(token, expiresAt);
  return { message: "Password changed. Other devices have been signed out." };
});
