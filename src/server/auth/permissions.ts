import type { Role } from "@prisma/client";

/**
 * Single source of truth for role permissions. Enforced in the service layer,
 * so every API route and server-rendered page goes through the same checks.
 * The UI also uses `can()` to hide controls, but that's cosmetic only.
 */
export const PERMISSIONS = {
  "settings:manage": ["SUPER_ADMIN"],
  "users:read": ["SUPER_ADMIN", "TEAM_ADMIN"],
  "users:manage": ["SUPER_ADMIN", "TEAM_ADMIN"], // TEAM_ADMIN limited to COACH/PLAYER, see canManageRole
  "players:read:all": ["SUPER_ADMIN", "TEAM_ADMIN"],
  "players:read:assigned": ["COACH"],
  "players:manage": ["SUPER_ADMIN", "TEAM_ADMIN"],
  "coaches:read": ["SUPER_ADMIN", "TEAM_ADMIN", "COACH", "PLAYER"],
  "coaches:manage": ["SUPER_ADMIN", "TEAM_ADMIN"],
  "training:read": ["SUPER_ADMIN", "TEAM_ADMIN", "COACH", "PLAYER"],
  "training:manage": ["SUPER_ADMIN", "TEAM_ADMIN", "COACH"],
  "attendance:read:all": ["SUPER_ADMIN", "TEAM_ADMIN", "COACH"],
  "attendance:manage": ["SUPER_ADMIN", "TEAM_ADMIN", "COACH"],
  "matches:read": ["SUPER_ADMIN", "TEAM_ADMIN", "COACH", "PLAYER"],
  "matches:manage": ["SUPER_ADMIN", "TEAM_ADMIN"],
  /** Live scoring and starting/finishing a match (coaches run the sideline). */
  "matches:score": ["SUPER_ADMIN", "TEAM_ADMIN", "COACH"],
  "stats:read:all": ["SUPER_ADMIN", "TEAM_ADMIN", "COACH"],
  "stats:manage": ["SUPER_ADMIN", "TEAM_ADMIN", "COACH"],
  "tournaments:read": ["SUPER_ADMIN", "TEAM_ADMIN", "COACH", "PLAYER"],
  "tournaments:manage": ["SUPER_ADMIN", "TEAM_ADMIN"],
  "announcements:read": ["SUPER_ADMIN", "TEAM_ADMIN", "COACH", "PLAYER"],
  "announcements:manage": ["SUPER_ADMIN", "TEAM_ADMIN"],
  "media:read": ["SUPER_ADMIN", "TEAM_ADMIN", "COACH", "PLAYER"],
  "media:create": ["SUPER_ADMIN", "TEAM_ADMIN", "COACH", "PLAYER"],
  "media:manage": ["SUPER_ADMIN", "TEAM_ADMIN"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}

/** Who may create/edit/deactivate users of a given role. */
export function canManageRole(actorRole: Role, targetRole: Role): boolean {
  if (actorRole === "SUPER_ADMIN") return true;
  if (actorRole === "TEAM_ADMIN") return targetRole === "COACH" || targetRole === "PLAYER";
  return false;
}

export const ROLE_LABELS: Record<Role, string> = {
  SUPER_ADMIN: "Super Admin",
  TEAM_ADMIN: "Team Admin",
  COACH: "Coach",
  PLAYER: "Player",
};
