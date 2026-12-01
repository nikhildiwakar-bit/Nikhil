import type { Metadata } from "next";
import { AuthForm, AuthLink } from "@/components/auth/auth-form";

export const metadata: Metadata = { title: "Forgot password" };

export default function ForgotPasswordPage() {
  return (
    <>
      <h1 className="mb-1 text-2xl font-bold uppercase">Reset password</h1>
      <p className="mb-6 text-sm text-muted-foreground">
        Enter your e-mail and we&apos;ll send you a reset link.
      </p>
      <AuthForm
        endpoint="/api/auth/forgot-password"
        submitLabel="Send reset link"
        fields={[{ name: "email", label: "E-mail", type: "email", autoComplete: "email" }]}
        footer={<AuthLink href="/login">Back to sign in</AuthLink>}
      />
    </>
  );
}
