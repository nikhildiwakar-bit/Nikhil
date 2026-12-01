"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ApiError, api } from "@/lib/api-client";

type P = { id: string; fullName: string; jerseyNumber: number | null };

export function AssignPlayers({
  coachId,
  players,
  assigned,
}: {
  coachId: string;
  players: P[];
  assigned: string[];
}) {
  const [selected, setSelected] = useState(new Set(assigned));
  const [pending, setPending] = useState(false);
  const router = useRouter();
  const toast = useToast();
  if (players.length === 0)
    return <p className="text-sm text-muted-foreground">Add players to the roster first.</p>;
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  return (
    <div>
      <div className="grid max-h-80 gap-1 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
        {players.map((p) => (
          <label
            key={p.id}
            className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted"
          >
            <input
              type="checkbox"
              checked={selected.has(p.id)}
              onChange={() => toggle(p.id)}
              className="h-4 w-4 accent-[hsl(var(--primary))]"
            />
            <span className="w-8 font-display font-bold text-muted-foreground">
              {p.jerseyNumber ?? "–"}
            </span>
            {p.fullName}
          </label>
        ))}
      </div>
      <Button
        className="mt-4"
        loading={pending}
        onClick={async () => {
          setPending(true);
          try {
            await api("PUT", `/api/v1/coaches/${coachId}/players`, { playerIds: [...selected] });
            toast.success("Assignments saved");
            router.refresh();
          } catch (e) {
            toast.error(e instanceof ApiError ? e.message : "Couldn't save");
          } finally {
            setPending(false);
          }
        }}
      >
        Save assignments ({selected.size})
      </Button>
    </div>
  );
}
