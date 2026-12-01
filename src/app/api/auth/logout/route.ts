import { cookies } from "next/headers";
import { publicRoute } from "@/server/api";
import { SESSION_COOKIE, clearSessionCookie, invalidateSession } from "@/server/auth/session";

export const POST = publicRoute(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (token) await invalidateSession(token);
  await clearSessionCookie();
  return undefined;
});
