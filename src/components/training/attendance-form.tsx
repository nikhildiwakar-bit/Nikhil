"use client";
import type { AttendanceStatus } from "@prisma/client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ApiError, api } from "@/lib/api-client";
import { cn } from "@/lib/utils";

type Row = {
  id: string;
  fullName: string;
  jerseyNumber: number | null;
  attendance: { status: AttendanceStatus } | null;
  rsvp?: { status: "GOING" | "MAYBE" | "NOT_GOING" } | null;
};
const RSVP_HINT = {
  GOING: "said going",
  MAYBE: "said maybe",
  NOT_GOING: "said can't come",
} as const;
const STATUSES: { value: AttendanceStatus; label: string; cls: string }[] = [
  {
    value: "PRESENT",
    label: "Present",
    cls: "data-[on=true]:bg-success data-[on=true]:text-white",
  },
  { value: "LATE", label: "Late", cls: "data-[on=true]:bg-warning data-[on=true]:text-white" },
  {
    value: "EXCUSED",
    label: "Excused",
    cls: "data-[on=true]:bg-muted-foreground data-[on=true]:text-white",
  },
  { value: "ABSENT", label: "Absent", cls: "data-[on=true]:bg-danger data-[on=true]:text-white" },
];

export function AttendanceForm({ trainingId, rows }: { trainingId: string; rows: Row[] }) {
  const [state, setState] = useState<Record<string, AttendanceStatus | undefined>>(() =>
    Object.fromEntries(rows.map((r) => [r.id, r.attendance?.status])),
  );
  const [pending, setPending] = useState(false);
  const router = useRouter();
  const toast = useToast();
  const marked = Object.values(state).filter(Boolean).length;

  async function save() {
    const records = Object.entries(state)
      .filter(([, s]) => s)
      .map(([playerId, status]) => ({ playerId, status }));
    if (!records.length) return toast.error("Mark at least one player");
    setPending(true);
    try {
      await api("PUT", `/api/v1/training/${trainingId}/attendance`, { records });
      toast.success(`Attendance saved for ${records.length} players`);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Couldn't save attendance");
    } finally {
      setPending(false);
    }
  }

  if (!rows.length)
    return <p className="text-sm text-muted-foreground">No active players in your scope.</p>;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {marked} of {rows.length} marked
        </p>
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            setState(Object.fromEntries(rows.map((r) => [r.id, state[r.id] ?? "PRESENT"])))
          }
        >
          Mark rest present
        </Button>
      </div>
      <ul className="divide-y rounded-lg border">
        {rows.map((r) => (
          <li
            key={r.id}
            className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <span className="text-sm font-medium">
              <span className="mr-2 inline-block w-7 font-display text-muted-foreground">
                {r.jerseyNumber ?? "–"}
              </span>
              {r.fullName}
              {r.rsvp && (
                <span className="ml-2 text-xs font-normal text-muted-foreground">
                  ({RSVP_HINT[r.rsvp.status]})
                </span>
              )}
            </span>
            <div
              role="radiogroup"
              aria-label={`Attendance for ${r.fullName}`}
              className="grid grid-cols-4 gap-1"
            >
              {STATUSES.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  role="radio"
                  aria-checked={state[r.id] === s.value}
                  data-on={state[r.id] === s.value}
                  onClick={() => setState((st) => ({ ...st, [r.id]: s.value }))}
                  className={cn(
                    "rounded-md border px-2 py-1.5 text-xs font-medium transition-colors hover:bg-muted",
                    s.cls,
                  )}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <Button className="mt-4" loading={pending} onClick={save}>
        Save attendance
      </Button>
    </div>
  );
}
