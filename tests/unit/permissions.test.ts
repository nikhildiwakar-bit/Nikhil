import { describe, expect, it } from "vitest";
import { PERMISSIONS, can, canManageRole, type Permission } from "@/server/auth/permissions";

type R = "SUPER_ADMIN" | "TEAM_ADMIN" | "COACH" | "PLAYER";
// Spec-derived expectations (Phase 3 brief). If the matrix changes, this test must change deliberately.
const expected: Record<Permission, R[]> = {
  "settings:manage": ["SUPER_ADMIN"],
  "users:read": ["SUPER_ADMIN", "TEAM_ADMIN"],
  "users:manage": ["SUPER_ADMIN", "TEAM_ADMIN"],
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
};

describe("permission matrix", () => {
  it("covers exactly the expected permissions", () => {
    expect(Object.keys(PERMISSIONS).sort()).toEqual(Object.keys(expected).sort());
  });
  for (const [perm, roles] of Object.entries(expected)) {
    it(perm, () => {
      for (const r of ["SUPER_ADMIN", "TEAM_ADMIN", "COACH", "PLAYER"] as const) {
        expect(can(r, perm as Permission), `${r} ${perm}`).toBe(roles.includes(r));
      }
    });
  }
  it("only Super Admin manages administrators", () => {
    expect(canManageRole("SUPER_ADMIN", "TEAM_ADMIN")).toBe(true);
    expect(canManageRole("SUPER_ADMIN", "SUPER_ADMIN")).toBe(true);
    expect(canManageRole("TEAM_ADMIN", "TEAM_ADMIN")).toBe(false);
    expect(canManageRole("TEAM_ADMIN", "SUPER_ADMIN")).toBe(false);
    expect(canManageRole("TEAM_ADMIN", "PLAYER")).toBe(true);
    expect(canManageRole("COACH", "PLAYER")).toBe(false);
  });
});
