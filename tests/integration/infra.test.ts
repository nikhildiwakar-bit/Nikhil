import { afterAll, describe, expect, it } from "vitest";
import { BASE } from "./config";
import { db } from "./helpers";

afterAll(() => db.$disconnect());

describe("database & infrastructure", () => {
  it("health endpoint reports database up", async () => {
    const r = await fetch(`${BASE}/api/health`);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ status: "ok", database: "up" });
  });

  it("all migrations are applied", async () => {
    const rows = await db.$queryRaw<
      { migration_name: string; finished_at: Date | null }[]
    >`SELECT migration_name, finished_at FROM _prisma_migrations ORDER BY migration_name`;
    expect(rows.map((r) => r.migration_name.replace(/^\d+_/, ""))).toEqual([
      "init",
      "check_constraints",
      "phase4_roster_fields",
      "phase5_rsvp_series",
      "phase6_8_availability_prefs",
      "performance_stats",
      "player_photos",
    ]);
    expect(rows.every((r) => r.finished_at)).toBe(true);
  });

  it("seed created the expected development data", async () => {
    const seeded = [
      "admin@jumbish.local",
      "teamadmin@jumbish.local",
      "coach@jumbish.local",
      "coach2@jumbish.local",
      "player@jumbish.local",
    ];
    expect(await db.user.count({ where: { email: { in: seeded } } })).toBe(5);
    expect(
      await db.player.count({ where: { fullName: { startsWith: "Demo Player" } } }),
    ).toBeGreaterThanOrEqual(14);
    expect(await db.coach.count()).toBeGreaterThanOrEqual(2);
  });

  it("enforces CHECK constraints at the database level", async () => {
    const team = await db.team.findFirstOrThrow();
    await expect(
      db.match.create({
        data: {
          teamId: team.id,
          opponentName: "X",
          startsAt: new Date(),
          location: "Y",
          ourScore: -3,
        },
      }),
    ).rejects.toThrow(/check constraint/i);
    await expect(
      db.trainingSession.create({
        data: {
          teamId: team.id,
          title: "X",
          location: "Y",
          startsAt: new Date("2026-01-02T10:00:00Z"),
          endsAt: new Date("2026-01-02T09:00:00Z"),
        },
      }),
    ).rejects.toThrow(/check constraint/i);
    await expect(
      db.player.create({
        data: { teamId: team.id, fullName: "X", joinedAt: new Date(), jerseyNumber: 150 },
      }),
    ).rejects.toThrow(/check constraint/i);
  });

  it("enforces unique and foreign-key constraints", async () => {
    const team = await db.team.findFirstOrThrow();
    await expect(
      db.user.create({ data: { teamId: team.id, email: "ADMIN@jumbish.local", name: "dup" } }),
    ).rejects.toThrow(); // case-insensitive unique index
    await expect(
      db.attendance.create({
        data: { trainingId: "missing", playerId: "missing", status: "PRESENT" },
      }),
    ).rejects.toThrow();
  });

  it("never stores plain-text passwords", async () => {
    const u = await db.user.findUniqueOrThrow({ where: { email: "admin@jumbish.local" } });
    expect(u.passwordHash).toMatch(/^\$argon2id\$/);
    expect(u.passwordHash).not.toContain("Jumbish-dev-2026");
  });

  it("sends security headers", async () => {
    const r = await fetch(`${BASE}/login`);
    expect(r.headers.get("x-frame-options")).toBe("DENY");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("x-powered-by")).toBeNull();
  });
});
