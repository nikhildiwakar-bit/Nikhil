import { redirect } from "next/navigation";
import { getCurrentActor } from "@/server/auth/current-user";
import { homePathForRole } from "@/lib/routes";

export const dynamic = "force-dynamic";

export default async function Home() {
  const actor = await getCurrentActor();
  redirect(actor ? homePathForRole(actor.role) : "/login");
}
