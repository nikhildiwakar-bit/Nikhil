import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm, AuthLink } from "@/components/auth/auth-form";
import { getCurrentActor } from "@/server/auth/current-user";
import { homePathForRole, safeNextPath } from "@/lib/routes";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const next = safeNextPath((await searchParams).next);
  const actor = await getCurrentActor();
  if (actor) redirect(next ?? homePathForRole(actor.role));
  return (
    <>
      <h1 className="mb-1 text-2xl font-bold uppercase">Sign in</h1>
      <p className="mb-6 text-sm text-muted-foreground">Accounts are created by your team admin.</p>
      <AuthForm
        endpoint="/api/auth/login"
        next={next}
        submitLabel="Sign in"
        fields={[
          { name: "email", label: "E-mail", type: "email", autoComplete: "email" },
          {
            name: "password",
            label: "Password",
            type: "password",
            autoComplete: "current-password",
          },
        ]}
        footer={<AuthLink href="/forgot-password">Forgot your password?</AuthLink>}
      />
    </>
  );
}
