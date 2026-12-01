import type { Metadata } from "next";
import { AuthForm, AuthLink } from "@/components/auth/auth-form";
import { EmptyState } from "@/components/ui/states";

export const metadata: Metadata = { title: "Set password" };

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; invite?: string }>;
}) {
  const { token, invite } = await searchParams;
  if (!token) {
    return (
      <EmptyState
        title="Missing link"
        description="Open the link from your e-mail, or request a new one."
        action={<AuthLink href="/forgot-password">Request a new link</AuthLink>}
        className="border-0 py-4"
      />
    );
  }
  const isInvite = invite === "1";
  return (
    <>
      <h1 className="mb-1 text-2xl font-bold uppercase">
        {isInvite ? "Welcome to the team" : "Choose a new password"}
      </h1>
      <p className="mb-6 text-sm text-muted-foreground">
        At least 10 characters, with a letter and a number.
      </p>
      <AuthForm
        endpoint="/api/auth/reset-password"
        extra={{ token }}
        submitLabel={isInvite ? "Set password & sign in" : "Update password"}
        fields={[
          {
            name: "password",
            label: "New password",
            type: "password",
            autoComplete: "new-password",
          },
          {
            name: "confirmPassword",
            label: "Confirm password",
            type: "password",
            autoComplete: "new-password",
          },
        ]}
        footer={<AuthLink href="/login">Back to sign in</AuthLink>}
      />
    </>
  );
}
