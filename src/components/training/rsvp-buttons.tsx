"use client";
import type { RsvpStatus } from "@prisma/client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useToast } from "@/components/ui/toast";
import { ApiError, api } from "@/lib/api-client";
import { cn } from "@/lib/utils";

const OPTIONS: { value: RsvpStatus; label: string; on: string }[] = [
  { value: "GOING", label: "Going", on: "bg-success text-white border-success" },
  { value: "MAYBE", label: "Maybe", on: "bg-warning text-white border-warning" },
  { value: "NOT_GOING", label: "Can't make it", on: "bg-danger text-white border-danger" },
];

/** Player's RSVP for one upcoming session. Optimistic, with rollback on error. */
export function RsvpButtons({
  trainingId,
  current,
  size = "md",
}: {
  trainingId: string;
  current: RsvpStatus | null;
  size?: "sm" | "md";
}) {
  const [value, setValue] = useState(current);
  const [pending, setPending] = useState(false);
  const router = useRouter();
  const toast = useToast();

  async function choose(next: RsvpStatus) {
    const prev = value;
    const clearing = next === value;
    setValue(clearing ? null : next);
    setPending(true);
    try {
      if (clearing) await api("DELETE", `/api/v1/training/${trainingId}/rsvp`);
      else await api("PUT", `/api/v1/training/${trainingId}/rsvp`, { status: next });
      toast.success(clearing ? "RSVP cleared" : "RSVP saved");
      router.refresh();
    } catch (e) {
      setValue(prev);
      toast.error(e instanceof ApiError ? e.message : "Couldn't save RSVP");
    } finally {
      setPending(false);
    }
  }

  return (
    <div role="radiogroup" aria-label="Are you coming?" className="inline-flex gap-1">
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          disabled={pending}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            void choose(o.value);
          }}
          className={cn(
            "rounded-md border font-medium transition-colors disabled:opacity-60",
            size === "sm" ? "px-2 py-1 text-xs" : "px-3 py-1.5 text-sm",
            value === o.value ? o.on : "hover:bg-muted",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
