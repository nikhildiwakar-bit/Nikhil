"use client";
import { Undo2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { ApiError, api } from "@/lib/api-client";
import { cn } from "@/lib/utils";

type Player = { id: string; fullName: string; jerseyNumber: number | null };
type Line = {
  playerId: string;
  pointsPlayed: number;
  oPoints: number;
  dPoints: number;
  goals: number;
  assists: number;
  blocks: number;
  hucks: number;
  skies: number;
  catches: number;
  drops: number;
  turnovers: number;
};
type Ev = {
  id: string;
  kind: string;
  payload: {
    line?: string[];
    start?: "O" | "D";
    scoredBy?: "us" | "them";
    playerId?: string;
    stat?: string;
  };
};
type State = {
  match: {
    status: string;
    ourScore: number | null;
    theirScore: number | null;
    opponentName: string;
  };
  stats: Line[];
  recent: Ev[];
};

const ACTIONS = [
  { stat: "goals", label: "Goal", tone: "good" },
  { stat: "assists", label: "Assist", tone: "good" },
  { stat: "blocks", label: "Block", tone: "good" },
  { stat: "hucks", label: "Huck", tone: "neutral" },
  { stat: "skies", label: "Sky", tone: "good" },
  { stat: "catches", label: "Catch", tone: "neutral" },
  { stat: "drops", label: "Drop", tone: "bad" },
  { stat: "turnovers", label: "Turnover", tone: "bad" },
] as const;
const LABEL: Record<string, string> = Object.fromEntries(ACTIONS.map((a) => [a.stat, a.label]));

/** Sideline stat tracker: line per point (O/D) + per-player actions, with undo. */
export function StatTracker({
  matchId,
  teamName,
  players,
  initial,
}: {
  matchId: string;
  teamName: string;
  players: Player[];
  initial: State;
}) {
  const toast = useToast();
  const [s, setS] = useState(initial);
  const [line, setLine] = useState<string[]>([]);
  const [start, setStart] = useState<"O" | "D">("O");
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const key = `jumbish-line-${matchId}`;

  // Success is shown in the Recent list (no pop-ups to cover the buttons); errors still toast.
  // Keep the current line across reloads (a convenience; safe to lose).
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "null");
      if (saved?.line) setLine(saved.line.filter((id: string) => players.some((p) => p.id === id)));
      if (saved?.start === "O" || saved?.start === "D") setStart(saved.start);
    } catch {}
  }, [key, players]);
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify({ line, start }));
    } catch {}
  }, [key, line, start]);

  const name = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const byPlayer = useMemo(() => new Map(s.stats.map((x) => [x.playerId, x])), [s.stats]);
  const closed =
    s.match.status === "COMPLETED" ||
    s.match.status === "CANCELLED" ||
    s.match.status === "POSTPONED";
  const ordered = [...players].sort(
    (a, b) => Number(line.includes(b.id)) - Number(line.includes(a.id)),
  );

  async function send(tag: string, path: string, body?: unknown, ok?: string) {
    setBusy(tag);
    try {
      const next = await api<State>("POST", `/api/v1/matches/${matchId}/track/${path}`, body);
      setS(next);
      if (ok) toast.success(ok);
      return true;
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Couldn't save");
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function point(scoredBy: "us" | "them") {
    const ok = await send(scoredBy, "point", { line, start, scoredBy });
    // Whoever scores pulls next: we scored → we defend; they scored → we receive.
    if (ok) setStart(scoredBy === "us" ? "D" : "O");
  }

  const toggle = (id: string) =>
    setLine((l) =>
      l.includes(id)
        ? l.filter((x) => x !== id)
        : l.length >= 7
          ? (toast.error("A line has 7 players"), l)
          : [...l, id],
    );

  const describe = (e: Ev) => {
    if (e.kind === "POINT")
      return `${e.payload.scoredBy === "us" ? teamName : s.match.opponentName} scored · ${e.payload.start === "O" ? "O" : "D"} line of ${e.payload.line?.length}`;
    const p = name.get(e.payload.playerId ?? "");
    return `${LABEL[e.payload.stat ?? ""] ?? e.payload.stat} · ${p ? p.fullName : "player"}`;
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Score */}
      <Card className="turf flex items-center justify-between gap-3 overflow-hidden border-0 p-5">
        <div className="min-w-0 text-center">
          <p className="truncate text-xs font-semibold uppercase tracking-wider text-white/70">
            {teamName}
          </p>
          <p className="font-display text-6xl font-extrabold italic tabular-nums text-primary">
            {s.match.ourScore ?? 0}
          </p>
        </div>
        <p className="text-sm font-medium text-white/70">
          {closed ? "Final" : s.match.status === "LIVE" ? "Live" : "Not started"}
        </p>
        <div className="min-w-0 text-center">
          <p className="truncate text-xs font-semibold uppercase tracking-wider text-white/70">
            {s.match.opponentName}
          </p>
          <p className="font-display text-6xl font-extrabold italic tabular-nums text-white">
            {s.match.theirScore ?? 0}
          </p>
        </div>
      </Card>
      {closed && (
        <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
          This match is {s.match.status.toLowerCase()}. Reopen it on the match page to keep
          tracking.
        </p>
      )}

      {/* Point: line + O/D */}
      <Card className="p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-xl font-bold uppercase italic">
            On the field <span className="text-primary">{line.length}/7</span>
          </h2>
          <div
            role="radiogroup"
            aria-label="Point starts on"
            className="inline-flex rounded-lg border p-1"
          >
            {(["O", "D"] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={start === v}
                onClick={() => setStart(v)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm font-semibold",
                  start === v
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {v === "O" ? "Offence (receive)" : "Defence (pull)"}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {players.map((p) => {
            const on = line.includes(p.id);
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(p.id)}
                className={cn(
                  "flex min-h-11 items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors",
                  on ? "border-primary bg-primary/10 font-semibold" : "hover:bg-muted",
                )}
              >
                <span
                  className={cn(
                    "w-7 shrink-0 font-display text-lg font-extrabold italic",
                    on ? "text-primary" : "text-muted-foreground",
                  )}
                >
                  {p.jerseyNumber ?? "–"}
                </span>
                <span className="truncate">{p.fullName}</span>
              </button>
            );
          })}
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <Button
            size="lg"
            disabled={!line.length || closed}
            loading={busy === "us"}
            onClick={() => point("us")}
          >
            We scored
          </Button>
          <Button
            size="lg"
            variant="outline"
            disabled={!line.length || closed}
            loading={busy === "them"}
            onClick={() => point("them")}
          >
            They scored
          </Button>
          {line.length > 0 && (
            <Button variant="ghost" className="col-span-2 sm:ml-auto" onClick={() => setLine([])}>
              Clear line
            </Button>
          )}
        </div>
      </Card>

      {/* Actions */}
      <Card className="p-4 sm:p-5">
        <h2 className="mb-3 font-display text-xl font-bold uppercase italic">Player action</h2>
        <div
          className="-mx-1 mb-3 flex gap-2 overflow-x-auto px-1 pb-1"
          role="radiogroup"
          aria-label="Player"
        >
          {ordered.map((p) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={selected === p.id}
              onClick={() => setSelected(p.id)}
              className={cn(
                "shrink-0 rounded-full border px-3 py-1.5 text-sm",
                selected === p.id
                  ? "border-primary bg-primary text-primary-foreground"
                  : line.includes(p.id)
                    ? "border-primary/50"
                    : "hover:bg-muted",
              )}
            >
              <span className="font-semibold">{p.jerseyNumber ?? "–"}</span>{" "}
              {p.fullName.split(" ")[0]}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-4 gap-2">
          {ACTIONS.map((a) => (
            <button
              key={a.stat}
              type="button"
              disabled={!selected || closed || busy !== null}
              onClick={() => send(a.stat, "stat", { playerId: selected, stat: a.stat })}
              className={cn(
                "min-h-14 rounded-xl border text-sm font-semibold transition-colors disabled:opacity-40",
                a.tone === "good" && "border-success/40 bg-success/10 hover:bg-success/20",
                a.tone === "bad" && "border-danger/40 bg-danger/10 hover:bg-danger/20",
                a.tone === "neutral" && "hover:bg-muted",
              )}
            >
              {a.label}
            </button>
          ))}
        </div>
        {!selected && <p className="mt-2 text-xs text-muted-foreground">Pick a player first.</p>}
      </Card>

      {/* Recent + undo */}
      <Card className="p-4 sm:p-5">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-display text-xl font-bold uppercase italic">Recent</h2>
          <Button
            variant="outline"
            size="sm"
            disabled={!s.recent.length || closed}
            loading={busy === "undo"}
            onClick={() => send("undo", "undo", undefined, "Last action undone")}
          >
            {busy !== "undo" && <Undo2 className="h-4 w-4" />} Undo last
          </Button>
        </div>
        {s.recent.length ? (
          <ul className="divide-y text-sm">
            {s.recent.map((e) => (
              <li key={e.id} className="py-2">
                {describe(e)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nothing tracked yet.</p>
        )}
      </Card>

      {/* Live totals */}
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="border-b bg-muted/50 text-xs uppercase text-muted-foreground">
            <tr>
              <th className="sticky left-0 bg-muted px-3 py-2 text-left">Player</th>
              {["Pts", "O", "D", "G", "A", "Blk", "Huck", "Sky", "Ctch", "Drop", "TO"].map((h) => (
                <th key={h} className="px-2 py-2 text-right">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {players
              .filter((p) => byPlayer.has(p.id))
              .map((p) => {
                const x = byPlayer.get(p.id)!;
                return (
                  <tr key={p.id} className="border-b last:border-0">
                    <td className="sticky left-0 bg-surface px-3 py-2 font-medium">{p.fullName}</td>
                    {[
                      x.pointsPlayed,
                      x.oPoints,
                      x.dPoints,
                      x.goals,
                      x.assists,
                      x.blocks,
                      x.hucks,
                      x.skies,
                      x.catches,
                      x.drops,
                      x.turnovers,
                    ].map((v, i) => (
                      <td key={i} className="px-2 py-2 text-right tabular-nums">
                        {v}
                      </td>
                    ))}
                  </tr>
                );
              })}
            {!s.stats.length && (
              <tr>
                <td colSpan={12} className="px-3 py-6 text-center text-muted-foreground">
                  Stats appear here as you track.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
