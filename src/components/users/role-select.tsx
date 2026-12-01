"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { ApiError, api } from "@/lib/api-client";

export function RoleSelect({
  userId,
  role,
  options,
}: {
  userId: string;
  role: string;
  options: { value: string; label: string }[];
}) {
  const [value, setValue] = useState(role);
  const [pending, setPending] = useState(false);
  const router = useRouter();
  const toast = useToast();
  return (
    <Select
      aria-label="Role"
      value={value}
      disabled={pending}
      className="h-9 w-40"
      onChange={async (e) => {
        const next = e.target.value;
        if (
          !window.confirm(
            `Change role to ${options.find((o) => o.value === next)?.label}? They'll need to sign in again.`,
          )
        )
          return;
        setPending(true);
        try {
          await api("PATCH", `/api/v1/users/${userId}`, { role: next });
          setValue(next);
          toast.success("Role updated");
          router.refresh();
        } catch (err) {
          toast.error(err instanceof ApiError ? err.message : "Couldn't change role");
        } finally {
          setPending(false);
        }
      }}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </Select>
  );
}
