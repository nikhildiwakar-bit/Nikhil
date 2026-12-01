"use client";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ApiError, api } from "@/lib/api-client";

type Props = Omit<ButtonProps, "onClick"> & {
  method: "POST" | "PATCH" | "PUT" | "DELETE";
  url: string;
  body?: unknown;
  confirm?: string;
  successMessage: string;
  redirectTo?: string;
  children: ReactNode;
};

/** A button that performs one API call, with confirm, loading and toast feedback. */
export function ActionButton({
  method,
  url,
  body,
  confirm,
  successMessage,
  redirectTo,
  children,
  ...props
}: Props) {
  const router = useRouter();
  const toast = useToast();
  const [pending, setPending] = useState(false);
  return (
    <Button
      {...props}
      loading={pending}
      onClick={async () => {
        if (confirm && !window.confirm(confirm)) return;
        setPending(true);
        try {
          const data = await api(method, url, body);
          toast.success(successMessage);
          if (
            data &&
            typeof data === "object" &&
            (data as { inviteEmailed?: boolean }).inviteEmailed === false
          ) {
            toast.error(
              "E-mail isn't configured, so the invite link was written to the server log instead.",
            );
          }
          if (redirectTo) router.push(redirectTo);
          router.refresh();
        } catch (err) {
          toast.error(err instanceof ApiError ? err.message : "Something went wrong");
        } finally {
          setPending(false);
        }
      }}
    >
      {children}
    </Button>
  );
}
