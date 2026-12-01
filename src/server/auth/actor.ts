import type { Role } from "@prisma/client";
import { AppError, forbidden } from "@/server/errors";
import { can, type Permission } from "./permissions";

/** The authenticated principal passed to every service call. */
export type Actor = {
  id: string;
  role: Role;
  teamId: string;
  name: string;
  email: string;
  playerId: string | null;
  coachId: string | null;
};

export function assertCan(actor: Actor, permission: Permission) {
  if (!can(actor.role, permission)) throw forbidden();
}

export function assertCanAny(actor: Actor, ...permissions: Permission[]) {
  if (!permissions.some((p) => can(actor.role, p))) throw forbidden();
}

export function assertSameTeam(actor: Actor, teamId: string | undefined | null) {
  // Don't reveal cross-team records exist.
  if (!teamId || teamId !== actor.teamId) throw new AppError("NOT_FOUND", "Resource not found");
}
