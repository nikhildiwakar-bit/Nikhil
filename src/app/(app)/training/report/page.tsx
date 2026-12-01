import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarCheck } from "lucide-react";
import { StatCard } from "@/components/data/stat-card";
import { Td, Th, THead, Table, Tr } from "@/components/data/table";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { requirePageActor } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { load } from "@/server/page";
import { attendanceReport } from "@/server/services/training";
import { toDateInput } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Attendance report" };

function rateTone(rate: number | null) {
  if (rate == null) return "text-muted-foreground";
  return rate >= 75 ? "text-success" : rate >= 50 ? "text-warning" : "text-danger";
}

export default async function AttendanceReportPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const actor = await requirePageActor();
  if (!can(actor.role, "attendance:read:all")) redirect("/me");
  const params = await searchParams;
  const r = await load(attendanceReport(actor, params));
  const tracked = r.rows.filter((x) => x.marked > 0);
  const totals = tracked.reduce(
    (a, x) => ({ attended: a.attended + x.PRESENT + x.LATE, marked: a.marked + x.marked }),
    { attended: 0, marked: 0 },
  );
  const teamRate = totals.marked ? Math.round((totals.attended / totals.marked) * 100) : null;
  const sorted = [...r.rows].sort(
    (a, b) => (b.rate ?? -1) - (a.rate ?? -1) || a.player.fullName.localeCompare(b.player.fullName),
  );

  return (
    <>
      <PageHeader
        title="Attendance report"
        description={
          actor.role === "COACH"
            ? "Your players' attendance at training."
            : "Team attendance at training."
        }
      />
      <form className="mb-6 flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="flex flex-col gap-1 text-sm font-medium">
          From
          <input
            type="date"
            name="from"
            defaultValue={toDateInput(r.from)}
            className="h-10 rounded-md border bg-surface px-3"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          To
          <input
            type="date"
            name="to"
            defaultValue={toDateInput(r.to)}
            className="h-10 rounded-md border bg-surface px-3"
          />
        </label>
        <button className="h-10 rounded-md border px-4 text-sm font-medium hover:bg-muted">
          Apply
        </button>
        {(params.from || params.to) && (
          <Link
            href="/training/report"
            className="inline-flex h-10 items-center px-2 text-sm text-muted-foreground hover:text-foreground"
          >
            Last 90 days
          </Link>
        )}
      </form>
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-3">
        <StatCard label="Sessions held" value={r.sessions} />
        <StatCard
          label="Team attendance"
          value={teamRate != null ? `${teamRate}%` : "–"}
          hint={
            totals.marked
              ? `${totals.attended} of ${totals.marked} check-ins`
              : "No attendance recorded"
          }
        />
        <StatCard label="Players tracked" value={`${tracked.length}/${r.rows.length}`} />
      </div>
      {r.rows.length === 0 ? (
        <EmptyState icon={CalendarCheck} title="No players" />
      ) : (
        <Table>
          <THead>
            <tr>
              <Th>Player</Th>
              <Th>Present</Th>
              <Th>Late</Th>
              <Th>Excused</Th>
              <Th>Absent</Th>
              <Th>Rate</Th>
            </tr>
          </THead>
          <tbody>
            {sorted.map((x) => (
              <Tr key={x.player.id}>
                <Td>
                  <Link
                    href={`/players/${x.player.id}`}
                    className="font-medium hover:text-primary hover:underline"
                  >
                    {x.player.fullName}
                  </Link>
                  {x.player.jerseyNumber != null && (
                    <span className="ml-1 text-xs text-muted-foreground">
                      #{x.player.jerseyNumber}
                    </span>
                  )}
                </Td>
                <Td>{x.PRESENT}</Td>
                <Td>{x.LATE}</Td>
                <Td>{x.EXCUSED}</Td>
                <Td>{x.ABSENT}</Td>
                <Td className={cn("font-display text-lg font-bold", rateTone(x.rate))}>
                  {x.rate != null ? `${x.rate}%` : "–"}
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        Rate = (present + late) ÷ sessions where the player was marked. Cancelled sessions
        don&apos;t count.
      </p>
    </>
  );
}
