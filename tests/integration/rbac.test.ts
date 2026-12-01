import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client, db, loginAs, uniq, users } from "./helpers";

type RoleKey = "superAdmin" | "teamAdmin" | "coach" | "player";
const clients = {} as Record<RoleKey, Client>;
let ids: {
  ownPlayer: string;
  otherPlayer: string;
  unassignedPlayer: string;
  training: string;
  match: string;
};

beforeAll(async () => {
  for (const k of ["superAdmin", "teamAdmin", "coach", "player"] as RoleKey[])
    clients[k] = await loginAs(users[k]);
  const own = await db.player.findFirstOrThrow({ where: { user: { email: users.player } } });
  const coachA = await db.coach.findFirstOrThrow({ where: { user: { email: users.coach } } });
  const other = await db.player.findFirstOrThrow({
    where: { id: { not: own.id }, coaches: { some: { id: coachA.id } } },
  });
  const unassigned = await db.player.findFirstOrThrow({
    where: { coaches: { none: { id: coachA.id } } },
  });
  const training = await db.trainingSession.findFirstOrThrow({
    where: { startsAt: { lt: new Date() } },
  });
  const match = await db.match.findFirstOrThrow({ where: { status: "COMPLETED" } });
  ids = {
    ownPlayer: own.id,
    otherPlayer: other.id,
    unassignedPlayer: unassigned.id,
    training: training.id,
    match: match.id,
  };
});
afterAll(() => db.$disconnect());

const future = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();

/** [description, request builder, expected status per role] */
type Case = [string, (c: Client) => Promise<{ status: number }>, Record<RoleKey, number>];
const cases: Case[] = [
  [
    "list users",
    (c) => c.get("/api/v1/users"),
    { superAdmin: 200, teamAdmin: 200, coach: 403, player: 403 },
  ],
  [
    "create player",
    (c) => c.post("/api/v1/players", { fullName: `RBAC ${uniq()}`, joinedAt: "2026-01-01" }),
    { superAdmin: 201, teamAdmin: 201, coach: 403, player: 403 },
  ],
  [
    "update player",
    (c) => c.patch(`/api/v1/players/${ids.otherPlayer}`, { phone: "123" }),
    { superAdmin: 200, teamAdmin: 200, coach: 403, player: 403 },
  ],
  [
    "create coach",
    (c) =>
      c.post("/api/v1/coaches", { fullName: "RBAC Coach", email: `rbac-coach-${uniq()}@x.com` }),
    { superAdmin: 201, teamAdmin: 201, coach: 403, player: 403 },
  ],
  [
    "create training",
    (c) =>
      c.post("/api/v1/training", {
        title: "RBAC",
        location: "Field",
        startsAt: future(48),
        endsAt: future(50),
      }),
    { superAdmin: 201, teamAdmin: 201, coach: 201, player: 403 },
  ],
  [
    "view training",
    (c) => c.get("/api/v1/training"),
    { superAdmin: 200, teamAdmin: 200, coach: 200, player: 200 },
  ],
  [
    "create match",
    (c) =>
      c.post("/api/v1/matches", {
        opponentName: "RBAC FC",
        location: "Field",
        startsAt: future(72),
      }),
    { superAdmin: 201, teamAdmin: 201, coach: 403, player: 403 },
  ],
  [
    "view matches",
    (c) => c.get("/api/v1/matches"),
    { superAdmin: 200, teamAdmin: 200, coach: 200, player: 200 },
  ],
  [
    "create tournament",
    (c) =>
      c.post("/api/v1/tournaments", {
        name: `RBAC Cup ${uniq()}`,
        location: "X",
        startDate: "2026-12-01",
        endDate: "2026-12-02",
      }),
    { superAdmin: 201, teamAdmin: 201, coach: 403, player: 403 },
  ],
  [
    "view tournaments",
    (c) => c.get("/api/v1/tournaments"),
    { superAdmin: 200, teamAdmin: 200, coach: 200, player: 200 },
  ],
  [
    "post announcement",
    (c) => c.post("/api/v1/announcements", { title: "RBAC", body: "test" }),
    { superAdmin: 201, teamAdmin: 201, coach: 403, player: 403 },
  ],
  [
    "view announcements",
    (c) => c.get("/api/v1/announcements"),
    { superAdmin: 200, teamAdmin: 200, coach: 200, player: 200 },
  ],
  [
    "team stats",
    (c) => c.get("/api/v1/stats"),
    { superAdmin: 200, teamAdmin: 200, coach: 200, player: 200 },
  ],
  [
    "update settings",
    (c) => c.patch("/api/v1/settings", { timezone: "Asia/Kolkata" }),
    { superAdmin: 200, teamAdmin: 403, coach: 403, player: 403 },
  ],
  [
    "record match stats",
    (c) =>
      c.put(`/api/v1/matches/${ids.match}/stats`, {
        stats: [{ playerId: ids.otherPlayer, goals: 1 }],
      }),
    { superAdmin: 200, teamAdmin: 200, coach: 200, player: 403 },
  ],
  [
    "record attendance",
    (c) =>
      c.put(`/api/v1/training/${ids.training}/attendance`, {
        records: [{ playerId: ids.otherPlayer, status: "PRESENT" }],
      }),
    { superAdmin: 200, teamAdmin: 200, coach: 200, player: 403 },
  ],
];

describe("role-based access control matrix (enforced by the API)", () => {
  for (const [name, run, expected] of cases) {
    it(name, async () => {
      for (const role of Object.keys(expected) as RoleKey[]) {
        const r = await run(clients[role]);
        expect(r.status, `${role} → ${name}`).toBe(expected[role]);
      }
    });
  }
});

describe("administrator management", () => {
  it("only Super Admin can create Team Admins / Super Admins", async () => {
    const email = () => `adm-${uniq()}@x.com`;
    expect(
      (
        await clients.teamAdmin.post("/api/v1/users", {
          name: "X",
          email: email(),
          role: "TEAM_ADMIN",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await clients.teamAdmin.post("/api/v1/users", {
          name: "X",
          email: email(),
          role: "SUPER_ADMIN",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await clients.superAdmin.post("/api/v1/users", {
          name: "X",
          email: email(),
          role: "TEAM_ADMIN",
        })
      ).status,
    ).toBe(201);
  });
  it("Team Admin cannot modify or delete a Super Admin", async () => {
    const sa = await db.user.findUniqueOrThrow({ where: { email: users.superAdmin } });
    expect(
      (await clients.teamAdmin.patch(`/api/v1/users/${sa.id}`, { isActive: false })).status,
    ).toBe(403);
    expect((await clients.teamAdmin.del(`/api/v1/users/${sa.id}`)).status).toBe(403);
  });
  it("Team Admin cannot promote someone to Team Admin", async () => {
    const created = await clients.teamAdmin.post("/api/v1/users", {
      name: "P",
      email: `p-${uniq()}@x.com`,
      role: "PLAYER",
    });
    expect(
      (
        await clients.teamAdmin.patch(`/api/v1/users/${created.data.user.id}`, {
          role: "TEAM_ADMIN",
        })
      ).status,
    ).toBe(403);
  });
  it("the last Super Admin cannot be demoted, and nobody can demote themselves", async () => {
    const sa = await db.user.findUniqueOrThrow({ where: { email: users.superAdmin } });
    const r = await clients.superAdmin.patch(`/api/v1/users/${sa.id}`, { role: "PLAYER" });
    expect(r.status).toBe(400);
  });
  it("role changes revoke existing sessions", async () => {
    const created = await clients.superAdmin.post("/api/v1/users", {
      name: "R",
      email: `r-${uniq()}@x.com`,
      role: "PLAYER",
    });
    const uid = created.data.user.id;
    await db.session.create({
      data: { id: `fake-${uniq()}`, userId: uid, expiresAt: new Date(Date.now() + 86400_000) },
    });
    await clients.superAdmin.patch(`/api/v1/users/${uid}`, { role: "COACH" });
    expect(await db.session.count({ where: { userId: uid } })).toBe(0);
  });
});

describe("row-level access", () => {
  it("a player sees only their own player record", async () => {
    const r = await clients.player.get("/api/v1/players");
    expect(r.status).toBe(200);
    expect(r.data.items.map((p: { id: string }) => p.id)).toEqual([ids.ownPlayer]);
    expect((await clients.player.get(`/api/v1/players/${ids.ownPlayer}`)).status).toBe(200);
    expect((await clients.player.get(`/api/v1/players/${ids.otherPlayer}`)).status).toBe(404);
  });
  it("a player sees only their own statistics", async () => {
    expect((await clients.player.get(`/api/v1/players/${ids.ownPlayer}/stats`)).status).toBe(200);
    expect((await clients.player.get(`/api/v1/players/${ids.otherPlayer}/stats`)).status).toBe(403);
  });
  it("a coach sees only assigned players", async () => {
    const coach = await db.coach.findFirstOrThrow({
      where: { user: { email: users.coach } },
      include: { players: true },
    });
    const r = await clients.coach.get("/api/v1/players?pageSize=100");
    expect(r.data.items.map((p: { id: string }) => p.id).sort()).toEqual(
      coach.players.map((p) => p.id).sort(),
    );
    expect((await clients.coach.get(`/api/v1/players/${ids.unassignedPlayer}`)).status).toBe(404);
  });
  it("a coach can't record attendance or stats for unassigned players", async () => {
    expect(
      (
        await clients.coach.put(`/api/v1/training/${ids.training}/attendance`, {
          records: [{ playerId: ids.unassignedPlayer, status: "PRESENT" }],
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await clients.coach.put(`/api/v1/matches/${ids.match}/stats`, {
          stats: [{ playerId: ids.unassignedPlayer, goals: 1 }],
        })
      ).status,
    ).toBe(403);
  });
  it("a player's attendance view contains only themself", async () => {
    const r = await clients.player.get(`/api/v1/training/${ids.training}/attendance`);
    expect(r.data.map((x: { id: string }) => x.id)).toEqual([ids.ownPlayer]);
  });
  it("notifications are private to their owner", async () => {
    const n = await db.notification.findFirstOrThrow({ where: { user: { email: users.player } } });
    expect((await clients.coach.patch(`/api/v1/notifications/${n.id}`, {})).status).toBe(404);
    expect((await clients.player.patch(`/api/v1/notifications/${n.id}`, {})).status).toBe(204);
  });
  it("records from another team are invisible", async () => {
    const other = await db.team.create({ data: { name: `Other ${uniq()}` } });
    const foreign = await db.player.create({
      data: { teamId: other.id, fullName: "Foreign", joinedAt: new Date() },
    });
    expect((await clients.superAdmin.get(`/api/v1/players/${foreign.id}`)).status).toBe(404);
    expect(
      (await clients.superAdmin.patch(`/api/v1/players/${foreign.id}`, { phone: "1" })).status,
    ).toBe(404);
    expect((await clients.superAdmin.del(`/api/v1/players/${foreign.id}`)).status).toBe(404);
    await db.team.delete({ where: { id: other.id } });
  });
});

describe("protected pages", () => {
  it("redirects anonymous visitors to /login with ?next", async () => {
    const r = await new Client().get("/players");
    expect(r.status).toBe(307);
    expect(r.headers.get("location")).toMatch(/\/login\?next=%2Fplayers$/);
  });
  it("a valid-looking but unknown cookie is still sent to /login by the server layout", async () => {
    const c = new Client();
    c.cookie = "__Host-jumbish_session=garbage";
    const r = await c.get("/dashboard");
    expect([307, 308]).toContain(r.status);
    expect(r.headers.get("location")).toMatch(/\/login/);
  });
  it("players are sent to /forbidden for admin pages, and no admin data is rendered", async () => {
    // Pages stream behind a loading skeleton, so the redirect is delivered in the
    // stream (meta refresh + RSC instruction) rather than as an HTTP 307.
    for (const path of ["/users", "/settings", "/players/new", "/coaches/new", "/matches/new"]) {
      const r = await clients.player.get(path);
      const redirected = [307, 308].includes(r.status)
        ? r.headers.get("location")
        : /http-equiv="refresh" content="\d+;url=([^"]+)"/.exec(r.text)?.[1];
      expect(redirected, path).toBe("/forbidden");
      expect(r.text, path).not.toContain("admin@jumbish.local");
      expect(r.text, path).not.toContain("Invite a user");
    }
  });
  it("signed-in users can open their pages", async () => {
    for (const path of [
      "/dashboard",
      "/me",
      "/training",
      "/matches",
      "/announcements",
      "/notifications",
    ]) {
      expect((await clients.player.get(path)).status, path).toBe(200);
    }
  });
});
