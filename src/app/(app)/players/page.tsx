import { isOpenAccess } from "@/server/auth/mode";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight, Plus, Upload, Users } from "lucide-react";
import { PlayerStatusBadge } from "@/components/data/badges";
import { Td, Th, THead, Table, Tr } from "@/components/data/table";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { PlayerCard } from "@/components/players/player-card";
import { LinkButton } from "@/components/ui/link-button";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { requirePageActor } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { load } from "@/server/page";
import { listPlayers } from "@/server/services/players";
import { titleCase } from "@/lib/format";
import { GENDERS, PLAYER_STATUSES, POSITIONS } from "@/lib/validation/resources";

export const metadata: Metadata = { title: "Players" };

const PAGE_SIZE = 24;
const selectCls = "h-10 rounded-md border bg-surface px-3 text-sm";
const ACCOUNT = {
  NONE: null,
  INVITED: <Badge tone="warning">Invited</Badge>,
  ACTIVE: <Badge tone="success">Login</Badge>,
  DEACTIVATED: <Badge tone="danger">Deactivated</Badge>,
} as const;

export default async function PlayersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const actor = await requirePageActor();
  if (actor.role === "PLAYER") redirect("/me");
  const params = await searchParams;
  const page = Math.max(1, Number(params.page) || 1);
  const view = params.view === "table" ? "table" : "cards";
  const { items, total } = await load(listPlayers(actor, { ...params, page, pageSize: PAGE_SIZE }));
  const canManage = can(actor.role, "players:manage");
  // Login status only matters when sign-in is enabled.
  const showLogin = canManage && !isOpenAccess();
  const filtered = Boolean(params.q || params.status || params.position || params.gender);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageHref = (p: number) => `/players?${new URLSearchParams({ ...params, page: String(p) })}`;

  return (
    <>
      <PageHeader
        title={actor.role === "COACH" ? "My players" : "Players"}
        description={`${total} player${total === 1 ? "" : "s"}${filtered ? " match your filters" : actor.role === "COACH" ? " assigned to you" : " on the roster"}.`}
        actions={
          canManage && (
            <>
              <LinkButton
                href="/players/import"
                className="bg-muted text-foreground hover:bg-muted/70"
              >
                <Upload className="h-4 w-4" /> Import
              </LinkButton>
              <LinkButton href="/players/new">
                <Plus className="h-4 w-4" /> Add player
              </LinkButton>
            </>
          )
        }
      />
      <nav aria-label="View" className="mb-3 inline-flex rounded-lg border bg-surface p-1">
        {(["cards", "table"] as const).map((v) => (
          <Link
            key={v}
            href={`/players?${new URLSearchParams({ ...params, view: v, page: "1" })}`}
            aria-current={view === v ? "page" : undefined}
            className={
              view === v
                ? "rounded-md bg-primary px-4 py-1.5 text-sm font-medium capitalize text-primary-foreground"
                : "rounded-md px-4 py-1.5 text-sm font-medium capitalize text-muted-foreground hover:text-foreground"
            }
          >
            {v}
          </Link>
        ))}
      </nav>
      <form
        className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-[1fr_auto_auto_auto_auto_auto]"
        role="search"
      >
        <input type="hidden" name="view" value={view} />
        <input
          name="q"
          defaultValue={params.q}
          placeholder="Search by name"
          aria-label="Search players"
          className="col-span-2 h-10 rounded-md border bg-surface px-3 text-sm lg:col-span-1"
        />
        <select
          name="status"
          defaultValue={params.status ?? ""}
          aria-label="Filter by status"
          className={selectCls}
        >
          <option value="">All statuses</option>
          {PLAYER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {titleCase(s)}
            </option>
          ))}
        </select>
        <select
          name="position"
          defaultValue={params.position ?? ""}
          aria-label="Filter by position"
          className={selectCls}
        >
          <option value="">All positions</option>
          {POSITIONS.map((s) => (
            <option key={s} value={s}>
              {titleCase(s)}
            </option>
          ))}
        </select>
        <select
          name="gender"
          defaultValue={params.gender ?? ""}
          aria-label="Filter by gender"
          className={selectCls}
        >
          <option value="">All genders</option>
          {GENDERS.map((s) => (
            <option key={s} value={s}>
              {titleCase(s)}
            </option>
          ))}
        </select>
        <select
          name="sort"
          defaultValue={params.sort ?? "jersey"}
          aria-label="Sort by"
          className={selectCls}
        >
          <option value="jersey">Sort: jersey</option>
          <option value="name">Sort: name</option>
          <option value="joined">Sort: newest</option>
        </select>
        <div className="col-span-2 flex gap-2 lg:col-span-1">
          <button className="h-10 flex-1 rounded-md border px-4 text-sm font-medium hover:bg-muted">
            Apply
          </button>
          {filtered && (
            <Link
              href="/players"
              className="inline-flex h-10 items-center rounded-md px-3 text-sm text-muted-foreground hover:text-foreground"
            >
              Clear
            </Link>
          )}
        </div>
      </form>
      {items.length === 0 ? (
        <EmptyState
          icon={Users}
          title={filtered ? "No players match" : "No players yet"}
          description={
            canManage && !filtered
              ? "Add players one by one or import your roster."
              : actor.role === "COACH" && !filtered
                ? "No players are assigned to you yet."
                : undefined
          }
        />
      ) : (
        <>
          {view === "cards" ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {items.map((p) => (
                <PlayerCard key={p.id} p={p} />
              ))}
            </div>
          ) : (
            <Table>
              <THead>
                <tr>
                  <Th className="w-14">#</Th>
                  <Th>Name</Th>
                  <Th>Position</Th>
                  <Th className="hidden sm:table-cell">Gender</Th>
                  <Th>Status</Th>
                  {showLogin && <Th className="hidden md:table-cell">App</Th>}
                </tr>
              </THead>
              <tbody>
                {items.map((p) => (
                  <Tr key={p.id}>
                    <Td className="font-display text-lg font-bold">{p.jerseyNumber ?? "–"}</Td>
                    <Td>
                      <span className="flex items-center gap-2.5">
                        <Avatar
                          name={p.fullName}
                          photoUrl={p.photoUrl}
                          fallback={p.fullName.charAt(0)}
                          className="h-8 w-8 text-sm"
                        />
                        <Link
                          href={`/players/${p.id}`}
                          className="font-medium hover:text-primary hover:underline"
                        >
                          {p.fullName}
                        </Link>
                      </span>
                    </Td>
                    <Td>{p.position ? titleCase(p.position) : "—"}</Td>
                    <Td className="hidden sm:table-cell">{p.gender ? titleCase(p.gender) : "—"}</Td>
                    <Td>
                      <PlayerStatusBadge status={p.status} />
                    </Td>
                    {showLogin && (
                      <Td className="hidden md:table-cell">
                        {ACCOUNT[p.account] ?? (
                          <span className="text-xs text-muted-foreground">No login</span>
                        )}
                      </Td>
                    )}
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
          {pages > 1 && (
            <nav aria-label="Pagination" className="mt-4 flex items-center justify-between text-sm">
              <span className="text-muted-foreground">
                Page {page} of {pages}
              </span>
              <div className="flex gap-2">
                {page > 1 && (
                  <Link
                    href={pageHref(page - 1)}
                    className="inline-flex h-9 items-center gap-1 rounded-md border px-3 hover:bg-muted"
                  >
                    <ChevronLeft className="h-4 w-4" /> Previous
                  </Link>
                )}
                {page < pages && (
                  <Link
                    href={pageHref(page + 1)}
                    className="inline-flex h-9 items-center gap-1 rounded-md border px-3 hover:bg-muted"
                  >
                    Next <ChevronRight className="h-4 w-4" />
                  </Link>
                )}
              </div>
            </nav>
          )}
        </>
      )}
    </>
  );
}
