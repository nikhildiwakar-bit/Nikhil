import { redirect } from "next/navigation";
import { isOpenAccess } from "@/server/auth/mode";
import type { Metadata } from "next";
import { Mail, ShieldCheck, Trash2, UserCheck, UserX } from "lucide-react";
import { ActionButton } from "@/components/forms/action-button";
import { ResourceForm } from "@/components/forms/resource-form";
import { Td, Th, THead, Table, Tr } from "@/components/data/table";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { RoleSelect } from "@/components/users/role-select";
import { requirePageActor } from "@/server/auth/current-user";
import { ROLE_LABELS, canManageRole } from "@/server/auth/permissions";
import { getTimezone, load } from "@/server/page";
import { listUsers } from "@/server/services/users";
import { formatDateTime } from "@/lib/format";
import { ROLES } from "@/lib/validation/resources";

export const metadata: Metadata = { title: "Users" };

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  // No accounts to manage without sign-in.
  if (isOpenAccess()) redirect("/dashboard");
  const actor = await requirePageActor();
  const q = (await searchParams).q;
  const [{ items, total }, tz] = await Promise.all([
    load(listUsers(actor, { q, pageSize: 100 })),
    getTimezone(actor.teamId),
  ]);
  const assignable = ROLES.filter((r) => canManageRole(actor.role, r)).map((r) => ({
    value: r,
    label: ROLE_LABELS[r],
  }));
  return (
    <>
      <PageHeader
        title="Users"
        description={`${total} account${total === 1 ? "" : "s"}. New users receive an e-mail invite to set their password.`}
      />
      <Card className="mb-6">
        <CardHeader>
          <CardTitle>Invite a user</CardTitle>
          <p className="text-sm text-muted-foreground">
            For coaches and players, prefer adding them on the Coaches/Players pages so their
            profile is created too.
          </p>
        </CardHeader>
        <CardContent>
          <ResourceForm
            method="POST"
            action="/api/v1/users"
            submitLabel="Send invite"
            successMessage="User created and invited"
            resetOnSuccess
            fields={[
              { name: "name", label: "Name", required: true, maxLength: 120 },
              { name: "email", label: "E-mail", type: "email", required: true, maxLength: 254 },
              {
                name: "role",
                label: "Role",
                type: "select",
                required: true,
                options: assignable,
                defaultValue: assignable.at(-1)?.value,
              },
            ]}
          />
        </CardContent>
      </Card>
      <form className="mb-4" role="search">
        <input
          name="q"
          defaultValue={q}
          placeholder="Search name or e-mail"
          aria-label="Search users"
          className="h-10 w-full rounded-md border bg-surface px-3 text-sm sm:max-w-sm"
        />
      </form>
      {items.length === 0 ? (
        <EmptyState icon={ShieldCheck} title="No users match" />
      ) : (
        <Table>
          <THead>
            <tr>
              <Th>User</Th>
              <Th>Role</Th>
              <Th>Status</Th>
              <Th className="hidden lg:table-cell">Last sign-in</Th>
              <Th className="text-right">Actions</Th>
            </tr>
          </THead>
          <tbody>
            {items.map((u) => {
              const manageable = canManageRole(actor.role, u.role) && u.id !== actor.id;
              return (
                <Tr key={u.id}>
                  <Td>
                    <p className="font-medium">
                      {u.name}
                      {u.id === actor.id && <span className="text-muted-foreground"> (you)</span>}
                    </p>
                    <p className="text-xs text-muted-foreground">{u.email}</p>
                  </Td>
                  <Td>
                    {manageable ? (
                      <RoleSelect userId={u.id} role={u.role} options={assignable} />
                    ) : (
                      <Badge>{ROLE_LABELS[u.role]}</Badge>
                    )}
                  </Td>
                  <Td>
                    {!u.isActive ? (
                      <Badge tone="danger">Deactivated</Badge>
                    ) : u.invitePending ? (
                      <Badge tone="warning">Invite pending</Badge>
                    ) : (
                      <Badge tone="success">Active</Badge>
                    )}
                  </Td>
                  <Td className="hidden text-muted-foreground lg:table-cell">
                    {u.lastLoginAt ? formatDateTime(u.lastLoginAt, tz) : "Never"}
                  </Td>
                  <Td>
                    {manageable && (
                      <div className="flex justify-end gap-1">
                        {u.invitePending && u.isActive && (
                          <ActionButton
                            size="icon"
                            variant="ghost"
                            method="POST"
                            url={`/api/v1/users/${u.id}/invite`}
                            successMessage="Invite re-sent"
                            aria-label="Resend invite"
                            title="Resend invite"
                          >
                            <Mail className="h-4 w-4" />
                          </ActionButton>
                        )}
                        <ActionButton
                          size="icon"
                          variant="ghost"
                          method="PATCH"
                          url={`/api/v1/users/${u.id}`}
                          body={{ isActive: !u.isActive }}
                          successMessage={
                            u.isActive ? "User deactivated and signed out" : "User reactivated"
                          }
                          aria-label={u.isActive ? "Deactivate" : "Reactivate"}
                          title={u.isActive ? "Deactivate" : "Reactivate"}
                          confirm={
                            u.isActive
                              ? `Deactivate ${u.name}? They'll be signed out immediately.`
                              : undefined
                          }
                        >
                          {u.isActive ? (
                            <UserX className="h-4 w-4 text-warning" />
                          ) : (
                            <UserCheck className="h-4 w-4 text-success" />
                          )}
                        </ActionButton>
                        <ActionButton
                          size="icon"
                          variant="ghost"
                          method="DELETE"
                          url={`/api/v1/users/${u.id}`}
                          confirm={`Permanently delete ${u.name}'s account?`}
                          successMessage="User deleted"
                          aria-label="Delete"
                          title="Delete"
                        >
                          <Trash2 className="h-4 w-4 text-danger" />
                        </ActionButton>
                      </div>
                    )}
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </>
  );
}
