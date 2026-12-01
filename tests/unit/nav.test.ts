import { describe, expect, it } from "vitest";
import { findNavItem, mobileNavForRole, navForRole, navItems } from "@/config/nav";
import { cn } from "@/lib/utils";

describe("navigation config", () => {
  it("has unique hrefs", () => {
    const hrefs = navItems.map((i) => i.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });
  it("matches nested routes to their module", () => {
    expect(findNavItem("/players/abc")?.title).toBe("Players");
    expect(findNavItem("/playersx")).toBeUndefined();
  });
  it("filters admin-only items by role", () => {
    const playerHrefs = navForRole("PLAYER").map((i) => i.href);
    expect(playerHrefs).toContain("/me");
    expect(playerHrefs).not.toContain("/users");
    expect(playerHrefs).not.toContain("/players");
    expect(navForRole("TEAM_ADMIN").map((i) => i.href)).toContain("/users");
    expect(navForRole("TEAM_ADMIN").map((i) => i.href)).not.toContain("/settings");
    expect(navForRole("SUPER_ADMIN").map((i) => i.href)).toContain("/settings");
  });
  it("can hide items (e.g. Users when there is no sign-in)", () => {
    expect(navForRole("SUPER_ADMIN", ["/users"]).map((i) => i.href)).not.toContain("/users");
    expect(navForRole("SUPER_ADMIN", ["/users"]).map((i) => i.href)).toContain("/settings");
  });
  it("gives every role at most four mobile tabs", () => {
    for (const r of ["SUPER_ADMIN", "TEAM_ADMIN", "COACH", "PLAYER"] as const) {
      const items = mobileNavForRole(r);
      expect(items.length).toBeGreaterThan(0);
      expect(items.length).toBeLessThanOrEqual(4);
    }
  });
});

describe("cn", () => {
  it("merges conflicting tailwind classes", () => {
    expect(cn("px-2", "px-4")).toBe("px-4");
  });
});
