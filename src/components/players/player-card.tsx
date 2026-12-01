import type { Gender, PlayerStatus, Position } from "@prisma/client";
import Link from "next/link";
import { PlayerStatusBadge } from "@/components/data/badges";
import { Avatar } from "@/components/ui/avatar";
import { titleCase } from "@/lib/format";

type P = {
  id: string;
  fullName: string;
  jerseyNumber: number | null;
  position: Position | null;
  gender: Gender | null;
  status: PlayerStatus;
  photoUrl: string | null;
};

/** Roster card styled like a jersey back: big number on turf, name below. */
export function PlayerCard({ p }: { p: P }) {
  const meta = [p.position && titleCase(p.position), p.gender && titleCase(p.gender)]
    .filter(Boolean)
    .join(" · ");
  return (
    <Link
      href={`/players/${p.id}`}
      className="group overflow-hidden rounded-xl border bg-surface shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md focus-visible:-translate-y-0.5"
    >
      <div className="turf relative flex h-24 items-end justify-between px-4 pb-3">
        <span className="endzone-stripes absolute inset-y-0 right-0 w-10 opacity-20" aria-hidden />
        <span className="relative font-display text-6xl font-extrabold italic leading-none tracking-tighter text-white drop-shadow-sm">
          {p.jerseyNumber ?? "–"}
        </span>
        <Avatar
          name={p.fullName}
          photoUrl={p.photoUrl}
          fallback={p.fullName
            .split(" ")
            .map((w) => w[0])
            .slice(0, 2)
            .join("")}
          className="relative h-12 w-12 border-2 border-white/80 bg-white/15 text-base text-white"
        />
      </div>
      <div className="flex items-start justify-between gap-2 p-4">
        <div className="min-w-0">
          <p className="truncate font-semibold group-hover:text-primary">{p.fullName}</p>
          <p className="truncate text-xs text-muted-foreground">{meta || "Position not set"}</p>
        </div>
        <PlayerStatusBadge status={p.status} />
      </div>
    </Link>
  );
}
