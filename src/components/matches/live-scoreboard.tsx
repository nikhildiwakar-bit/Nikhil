"use client";
import type { MatchStatus } from "@prisma/client";
import { Minus, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { MatchStatusBadge } from "@/components/data/badges";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { ApiError, api } from "@/lib/api-client";
import { cn } from "@/lib/utils";

type M = {
  id: string;
  status: MatchStatus;
  ourScore: number | null;
  theirScore: number | null;
  opponentName: string;
  spiritScore: number | null;
};

/**
 * Scoreboard. Scorers (coaches/admins) get +1/−1 and start/finish controls;
 * everyone sees it refresh every 15 seconds while the match is live.
 */
export function LiveScoreboard({
  match,
  canScore,
  teamName,
}: {
  match: M;
  canScore: boolean;
  teamName: string;
}) {
  const [m, setM] = useState(match);
  const [pending, setPending] = useState<string | null>(null);
  const router = useRouter();
  const toast = useToast();
  useEffect(() => setM(match), [match]);
  useEffect(() => {
    if (m.status !== "LIVE") return;
    const t = setInterval(() => router.refresh(), 15_000);
    return () => clearInterval(t);
  }, [m.status, router]);

  async function call(key: string, path: string, body: unknown, ok?: string) {
    setPending(key);
    try {
      const next = await api<M>("POST", `/api/v1/matches/${m.id}/${path}`, body);
      setM((cur) => ({ ...cur, ...next }));
      if (ok) toast.success(ok);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Couldn't update the match");
    } finally {
      setPending(null);
    }
  }

  const scoring = canScore && (m.status === "LIVE" || m.status === "SCHEDULED");
  const side = (team: "us" | "them", name: string, value: number | null) => (
    <div className="flex min-w-0 flex-col items-center gap-3">
      <p className="max-w-full truncate text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        {name}
      </p>
      <p
        className={cn(
          "font-display text-7xl font-extrabold tabular-nums sm:text-8xl",
          team === "us" && "text-primary",
        )}
        aria-live="polite"
      >
        {value ?? "–"}
      </p>
      {scoring && (
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="icon"
            aria-label={`Minus one for ${name}`}
            loading={pending === `${team}-1`}
            onClick={() => call(`${team}-1`, "score", { team, delta: -1 })}
          >
            {pending !== `${team}-1` && <Minus className="h-5 w-5" />}
          </Button>
          <Button
            size="lg"
            className="min-w-24"
            aria-label={`Point for ${name}`}
            loading={pending === `${team}+1`}
            onClick={() => call(`${team}+1`, "score", { team, delta: 1 })}
          >
            {pending !== `${team}+1` && <Plus className="h-5 w-5" />} Point
          </Button>
        </div>
      )}
    </div>
  );

  return (
    <Card className="mb-6 p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MatchStatusBadge status={m.status} />
          {m.status === "LIVE" && (
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span className="h-2 w-2 animate-pulse rounded-full bg-danger" aria-hidden /> Updates
              every 15 s
            </span>
          )}
        </div>
        {m.spiritScore != null && (
          <p className="text-sm text-muted-foreground">Spirit {m.spiritScore}/20</p>
        )}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-3">
        {side("us", teamName, m.ourScore)}
        <p className="pt-10 font-display text-4xl text-muted-foreground sm:pt-12">–</p>
        {side("them", m.opponentName, m.theirScore)}
      </div>
      {canScore && (
        <div className="mt-6 flex flex-wrap justify-center gap-2 border-t pt-4">
          {m.status === "SCHEDULED" && (
            <Button
              loading={pending === "start"}
              onClick={() => call("start", "status", { status: "LIVE" }, "Match started")}
            >
              Start match
            </Button>
          )}
          {m.status === "LIVE" && (
            <Button
              variant="secondary"
              loading={pending === "finish"}
              onClick={() =>
                window.confirm(
                  `Finish the match at ${m.ourScore ?? 0}–${m.theirScore ?? 0}? The team will be notified.`,
                ) && call("finish", "status", { status: "COMPLETED" }, "Final score saved")
              }
            >
              Finish match
            </Button>
          )}
          {m.status === "COMPLETED" && (
            <Button
              variant="outline"
              loading={pending === "reopen"}
              onClick={() => call("reopen", "status", { status: "LIVE" }, "Match reopened")}
            >
              Reopen to correct score
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}
