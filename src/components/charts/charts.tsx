import { cn } from "@/lib/utils";

/**
 * Charts drawn as plain HTML rows so they stay legible at any width and need no
 * library. Every mark has a hover tooltip and a visible value; the analytics
 * page also shows the same numbers as a table.
 */

function Tip({ children }: { children: React.ReactNode }) {
  return (
    <span
      role="tooltip"
      className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1.5 hidden -translate-x-1/2 whitespace-nowrap rounded-md border bg-surface px-2 py-1 text-xs shadow-md group-hover:block group-focus-visible:block"
    >
      {children}
    </span>
  );
}

export type ResultRow = { id: string; label: string; sub: string; margin: number; score: string };

/** Diverging bars around zero: won by (right, blue) and lost by (left, red). */
export function MarginChart({ rows }: { rows: ResultRow[] }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.margin)));
  return (
    <div>
      <div className="mb-2 flex justify-between text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: "var(--viz-neg)" }} /> Lost
          by
        </span>
        <span className="flex items-center gap-1.5">
          Won by{" "}
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: "var(--viz-pos)" }} />
        </span>
      </div>
      <ul className="space-y-1.5">
        {rows.map((r) => {
          const w = `${(Math.abs(r.margin) / max) * 50}%`;
          return (
            <li
              key={r.id}
              className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] items-center gap-3 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]"
            >
              <span className="min-w-0 truncate text-sm">
                {r.label}
                <span className="block truncate text-xs text-muted-foreground">{r.sub}</span>
              </span>
              <span
                tabIndex={0}
                className="group relative block h-6 rounded-sm outline-none"
                style={{
                  background:
                    "linear-gradient(to right, transparent calc(50% - 0.5px), var(--viz-grid) calc(50% - 0.5px), var(--viz-grid) calc(50% + 0.5px), transparent calc(50% + 0.5px))",
                }}
              >
                <span
                  className={cn(
                    "absolute top-0 h-full",
                    r.margin >= 0 ? "left-1/2 rounded-r" : "right-1/2 rounded-l",
                  )}
                  style={{
                    width: w,
                    minWidth: r.margin === 0 ? 0 : 3,
                    background: r.margin >= 0 ? "var(--viz-pos)" : "var(--viz-neg)",
                  }}
                />
                {(() => {
                  const pct = (Math.abs(r.margin) / max) * 50;
                  const inside = pct > 38; // long bars carry their label inside the end
                  const offset = inside
                    ? `calc(50% + ${pct}% - 2.25rem)`
                    : `calc(50% + ${pct}% + 0.25rem)`;
                  return (
                    <span
                      className={cn(
                        "absolute top-1/2 w-8 -translate-y-1/2 text-xs font-semibold tabular-nums",
                        inside ? "text-white" : "text-foreground",
                        r.margin >= 0
                          ? inside
                            ? "text-right"
                            : "text-left"
                          : inside
                            ? "text-left"
                            : "text-right",
                      )}
                      style={r.margin >= 0 ? { left: offset } : { right: offset }}
                    >
                      {r.margin > 0 ? `+${r.margin}` : r.margin}
                    </span>
                  );
                })()}
                <Tip>
                  {r.label} · {r.score} ·{" "}
                  {r.margin > 0
                    ? `won by ${r.margin}`
                    : r.margin < 0
                      ? `lost by ${-r.margin}`
                      : "draw"}
                </Tip>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export type ContributorRow = { id: string; name: string; goals: number; assists: number };

/** Stacked horizontal bars: goals (slot 1) + assists (slot 2), 2px gap between segments. */
export function ContributorsChart({ rows }: { rows: ContributorRow[] }) {
  const max = Math.max(1, ...rows.map((r) => r.goals + r.assists));
  return (
    <div>
      <div className="mb-2 flex gap-4 text-xs text-muted-foreground" aria-label="Legend">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: "var(--viz-1)" }} /> Goals
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: "var(--viz-2)" }} /> Assists
        </span>
      </div>
      <ul className="space-y-1.5">
        {rows.map((r) => {
          const total = r.goals + r.assists;
          return (
            <li
              key={r.id}
              className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_2.5rem] items-center gap-3 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_2.5rem]"
            >
              <span className="truncate text-sm">{r.name}</span>
              <span
                tabIndex={0}
                className="group relative flex h-5 gap-[2px] outline-none"
                style={{ width: `${(total / max) * 100}%` }}
              >
                {r.goals > 0 && (
                  <span
                    className="h-full rounded-l-sm last:rounded-r-sm"
                    style={{ flex: r.goals, background: "var(--viz-1)" }}
                  />
                )}
                {r.assists > 0 && (
                  <span
                    className="h-full rounded-r-sm first:rounded-l-sm"
                    style={{ flex: r.assists, background: "var(--viz-2)" }}
                  />
                )}
                <Tip>
                  {r.name}: {r.goals} goals · {r.assists} assists
                </Tip>
              </span>
              <span className="text-right text-sm font-semibold tabular-nums">{total}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export type TrendPoint = { label: string; rate: number | null; detail: string };

/** Weekly attendance %, columns on a 0–100 scale; empty weeks show a dash. */
export function AttendanceTrendChart({ points }: { points: TrendPoint[] }) {
  return (
    <div>
      <div className="relative">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-40">
          {[100, 50, 0].map((v) => (
            <div
              key={v}
              className="absolute inset-x-0 border-t"
              style={{ top: `${100 - v}%`, borderColor: "var(--viz-grid)" }}
            >
              <span className="absolute -top-2 left-0 bg-surface pr-1 text-[11px] text-muted-foreground">
                {v}%
              </span>
            </div>
          ))}
        </div>
        <div className="flex h-40 items-end gap-[2px] pl-9">
          {points.map((p, i) => (
            <div
              key={i}
              tabIndex={0}
              className="group relative flex h-full flex-1 items-end outline-none"
            >
              {p.rate != null ? (
                <div
                  className="w-full rounded-t-[4px]"
                  style={{ height: `${Math.max(p.rate, 1)}%`, background: "var(--viz-1)" }}
                />
              ) : (
                <div className="w-full text-center text-xs text-muted-foreground">–</div>
              )}
              <Tip>
                {p.label}: {p.rate != null ? `${p.rate}% (${p.detail})` : "no sessions marked"}
              </Tip>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-1 flex gap-[2px] pl-9 text-[11px] text-muted-foreground">
        {points.map((p, i) => (
          <span
            key={i}
            className={cn("flex-1 truncate text-center", i % 2 === 1 && "max-sm:invisible")}
          >
            {p.label}
          </span>
        ))}
      </div>
    </div>
  );
}
