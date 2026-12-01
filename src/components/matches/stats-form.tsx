"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ApiError, api } from "@/lib/api-client";

type Line = {
  played: boolean;
  goals: number;
  assists: number;
  blocks: number;
  catches: number;
  turnovers: number;
  oPoints: number;
  dPoints: number;
  hucks: number;
  skies: number;
  drops: number;
};
type Row = { id: string; fullName: string; jerseyNumber: number | null; line: Line | null };
const COLS = [
  ["oPoints", "O pts"],
  ["dPoints", "D pts"],
  ["goals", "G"],
  ["assists", "A"],
  ["blocks", "Blk"],
  ["hucks", "Huck"],
  ["skies", "Sky"],
  ["catches", "Catch"],
  ["drops", "Drop"],
  ["turnovers", "TO"],
] as const;
const empty: Line = {
  played: false,
  goals: 0,
  assists: 0,
  blocks: 0,
  catches: 0,
  turnovers: 0,
  oPoints: 0,
  dPoints: 0,
  hucks: 0,
  skies: 0,
  drops: 0,
};

export function StatsForm({ matchId, rows }: { matchId: string; rows: Row[] }) {
  const [lines, setLines] = useState<Record<string, Line>>(() =>
    Object.fromEntries(rows.map((r) => [r.id, r.line ?? empty])),
  );
  const [pending, setPending] = useState(false);
  const router = useRouter();
  const toast = useToast();
  const set = (id: string, patch: Partial<Line>) =>
    setLines((l) => ({ ...l, [id]: { ...l[id]!, ...patch } }));

  async function save() {
    const stats = Object.entries(lines)
      .filter(([, l]) => l.played)
      .map(([playerId, l]) => ({ playerId, ...l }));
    if (!stats.length) return toast.error("Tick 'Played' for at least one player");
    setPending(true);
    try {
      await api("PUT", `/api/v1/matches/${matchId}/stats`, { stats });
      toast.success(`Stats saved for ${stats.length} players`);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Couldn't save stats");
    } finally {
      setPending(false);
    }
  }

  if (!rows.length)
    return <p className="text-sm text-muted-foreground">No players in your scope.</p>;
  return (
    <div>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[980px] text-sm">
          <thead className="border-b bg-muted/50 text-xs uppercase text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left">Player</th>
              <th className="px-2 py-2">Played</th>
              {COLS.map(([, l]) => (
                <th key={l} className="px-2 py-2">
                  {l}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const l = lines[r.id]!;
              return (
                <tr key={r.id} className="border-b last:border-0">
                  <td className="px-3 py-2 font-medium">
                    <span className="mr-2 inline-block w-6 font-display text-muted-foreground">
                      {r.jerseyNumber ?? "–"}
                    </span>
                    {r.fullName}
                  </td>
                  <td className="px-2 py-2 text-center">
                    <input
                      type="checkbox"
                      aria-label={`${r.fullName} played`}
                      checked={l.played}
                      onChange={(e) => set(r.id, { played: e.target.checked })}
                      className="h-4 w-4 accent-[hsl(var(--primary))]"
                    />
                  </td>
                  {COLS.map(([k, label]) => (
                    <td key={k} className="px-1 py-1">
                      <input
                        type="number"
                        min={0}
                        max={999}
                        inputMode="numeric"
                        aria-label={`${r.fullName} ${label}`}
                        disabled={!l.played}
                        value={l[k]}
                        onChange={(e) =>
                          set(r.id, { [k]: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="h-9 w-16 rounded-md border bg-surface px-2 text-center disabled:opacity-40"
                      />
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Button className="mt-4" loading={pending} onClick={save}>
        Save stats
      </Button>
    </div>
  );
}
