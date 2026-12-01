"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label } from "@/components/ui/input";
import { ApiError, api } from "@/lib/api-client";

type Field = { name: string; label: string; type: string; autoComplete: string };

type Props = {
  endpoint: string;
  fields: Field[];
  submitLabel: string;
  extra?: Record<string, string>;
  /** Overrides the redirect returned by the API (used for ?next=). */
  next?: string | null;
  footer?: ReactNode;
  onSuccessMessage?: string;
};

/** Shared form for login / forgot / reset, wired to the real auth API. */
export function AuthForm({
  endpoint,
  fields,
  submitLabel,
  extra,
  next,
  footer,
  onSuccessMessage,
}: Props) {
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const [message, setMessage] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setErrors({});
    setMessage(null);
    try {
      const data = await api<{ redirectTo?: string; message?: string }>("POST", endpoint, {
        ...values,
        ...extra,
      });
      if (data?.redirectTo) {
        router.replace(next ?? data.redirectTo);
        router.refresh();
        return;
      }
      setMessage({ kind: "success", text: onSuccessMessage ?? data?.message ?? "Done" });
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors ?? {});
        setMessage({ kind: "error", text: err.message });
      } else setMessage({ kind: "error", text: "Something went wrong. Please try again." });
    }
    setPending(false);
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      {fields.map((f) => {
        const err = errors[f.name]?.[0];
        return (
          <div key={f.name} className="flex flex-col gap-1.5">
            <Label htmlFor={f.name}>{f.label}</Label>
            <Input
              id={f.name}
              name={f.name}
              type={f.type}
              autoComplete={f.autoComplete}
              required
              value={values[f.name] ?? ""}
              onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
              aria-invalid={err ? true : undefined}
            />
            <FieldError message={err} />
          </div>
        );
      })}
      {message && (
        <p
          role={message.kind === "error" ? "alert" : "status"}
          className={
            message.kind === "error"
              ? "rounded-md bg-danger/10 p-3 text-sm text-danger"
              : "rounded-md bg-success/10 p-3 text-sm text-success"
          }
        >
          {message.text}
        </p>
      )}
      <Button type="submit" size="lg" loading={pending} className="w-full">
        {submitLabel}
      </Button>
      {footer && <div className="text-center text-sm text-muted-foreground">{footer}</div>}
    </form>
  );
}

export function AuthLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="font-medium text-primary hover:underline">
      {children}
    </Link>
  );
}
