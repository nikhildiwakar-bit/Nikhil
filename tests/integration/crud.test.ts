import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client, clearMail, db, loginAs, tokenFromMail, uniq, users } from "./helpers";

let admin: Client;
let player: Client;
const future = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();

beforeAll(async () => {
  admin = await loginAs(users.teamAdmin);
  player = await loginAs(users.player);
});
afterAll(() => db.$disconnect());

describe("players", () => {
  it("create → read → update → delete", async () => {
    const jersey = 90 + Math.floor(Math.random() * 9);
    await db.player.updateMany({ where: { jerseyNumber: jersey }, data: { jerseyNumber: null } });
    const c = await admin.post("/api/v1/players", {
      fullName: "Crud Player",
      jerseyNumber: jersey,
      position: "HANDLER",
      joinedAt: "2026-03-01",
      email: "",
    });
    expect(c.status).toBe(201);
    const id = c.data.player.id;
    expect(c.data.player).toMatchObject({
      fullName: "Crud Player",
      jerseyNumber: jersey,
      email: null,
      status: "ACTIVE",
    });

    const list = await admin.get(`/api/v1/players?q=crud%20player`);
    expect(list.data.items.some((p: { id: string }) => p.id === id)).toBe(true);

    const dup = await admin.post("/api/v1/players", {
      fullName: "Dup",
      jerseyNumber: jersey,
      joinedAt: "2026-03-01",
    });
    // Jersey numbers may repeat (the real roster has duplicates).
    expect(dup.status).toBe(201);
    await admin.del(`/api/v1/players/${dup.data.player.id}`);

    const u = await admin.patch(`/api/v1/players/${id}`, {
      status: "INJURED",
      phone: "+91 99999 00000",
    });
    expect(u.status).toBe(200);
    expect(u.data).toMatchObject({ status: "INJURED", phone: "+91 99999 00000" });

    const bad = await admin.patch(`/api/v1/players/${id}`, { jerseyNumber: 120 });
    expect(bad.status).toBe(422);

    expect((await admin.del(`/api/v1/players/${id}`)).status).toBe(204);
    expect((await admin.get(`/api/v1/players/${id}`)).status).toBe(404);
  });

  it("can create a player with a login (invite e-mailed)", async () => {
    await clearMail();
    const email = `pl-${uniq()}@x.com`;
    const r = await admin.post("/api/v1/players", {
      fullName: "Invited Player",
      joinedAt: "2026-01-01",
      email,
      createAccount: true,
    });
    expect(r.status).toBe(201);
    expect(r.data.inviteEmailed).toBe(true);
    const { token } = await tokenFromMail(email);
    const c = new Client();
    const accept = await c.post("/api/auth/reset-password", {
      token,
      password: "PlayerPass123",
      confirmPassword: "PlayerPass123",
    });
    expect(accept.data.redirectTo).toBe("/me");
    const me = await c.get("/api/auth/me");
    expect(me.data.playerId).toBe(r.data.player.id);
  });

  it("requires an e-mail when creating an account", async () => {
    const r = await admin.post("/api/v1/players", {
      fullName: "No Mail",
      joinedAt: "2026-01-01",
      createAccount: true,
    });
    expect(r.status).toBe(422);
    expect(r.error.fieldErrors.email).toBeTruthy();
  });
});

describe("coaches", () => {
  it("create (with login) → assign players → update → delete", async () => {
    const email = `coach-${uniq()}@x.com`;
    const c = await admin.post("/api/v1/coaches", {
      fullName: "Crud Coach",
      email,
      responsibilities: "Defense, Fitness",
      createAccount: true,
    });
    expect(c.status).toBe(201);
    const id = c.data.coach.id;
    expect(c.data.coach.responsibilities).toEqual(["Defense", "Fitness"]);
    expect((await db.user.findUniqueOrThrow({ where: { email } })).role).toBe("COACH");

    const players = await db.player.findMany({ take: 3, select: { id: true } });
    const a = await admin.put(`/api/v1/coaches/${id}/players`, {
      playerIds: players.map((p) => p.id),
    });
    expect(a.status).toBe(200);
    expect(a.data).toHaveLength(3);
    expect(
      (await admin.put(`/api/v1/coaches/${id}/players`, { playerIds: ["does-not-exist"] })).status,
    ).toBe(400);

    const u = await admin.patch(`/api/v1/coaches/${id}`, { bio: "Updated bio" });
    expect(u.data.bio).toBe("Updated bio");
    const list = await player.get("/api/v1/coaches");
    const seen = list.data.find((x: { id: string }) => x.id === id);
    expect(seen.user).toBeUndefined(); // players don't see coach e-mail

    expect((await admin.del(`/api/v1/coaches/${id}`)).status).toBe(204);
    expect(await db.user.findUnique({ where: { email } })).toBeNull();
  });
});

describe("training & attendance", () => {
  it("create → notify → update → attendance → delete", async () => {
    const before = await db.notification.count({
      where: { user: { email: users.player }, type: "TRAINING" },
    });
    const c = await admin.post("/api/v1/training", {
      title: "Crud Session",
      location: "Ground 2",
      startsAt: future(2),
      endsAt: future(4),
      notes: "Bring cones",
    });
    expect(c.status).toBe(201);
    const id = c.data.id;
    expect(
      await db.notification.count({ where: { user: { email: users.player }, type: "TRAINING" } }),
    ).toBe(before + 1);

    const invalid = await admin.patch(`/api/v1/training/${id}`, { endsAt: future(1) });
    expect(invalid.status).toBe(422);

    const roster = await admin.get(`/api/v1/training/${id}/attendance`);
    expect(roster.status).toBe(200);
    const [p1, p2] = roster.data;
    const save = await admin.put(`/api/v1/training/${id}/attendance`, {
      records: [
        { playerId: p1.id, status: "PRESENT" },
        { playerId: p2.id, status: "LATE", note: "Traffic" },
      ],
    });
    expect(save.status).toBe(200);
    expect(save.data.find((x: { id: string }) => x.id === p2.id).attendance).toEqual({
      status: "LATE",
      note: "Traffic",
    });
    // upsert, not duplicate
    await admin.put(`/api/v1/training/${id}/attendance`, {
      records: [{ playerId: p2.id, status: "PRESENT" }],
    });
    expect(await db.attendance.count({ where: { trainingId: id } })).toBe(2);

    const far = await admin.post("/api/v1/training", {
      title: "Far",
      location: "X",
      startsAt: future(24 * 10),
      endsAt: future(24 * 10 + 2),
    });
    expect(
      (
        await admin.put(`/api/v1/training/${far.data.id}/attendance`, {
          records: [{ playerId: p1.id, status: "PRESENT" }],
        })
      ).status,
    ).toBe(400);

    const cancel = await admin.patch(`/api/v1/training/${id}`, { cancelled: true });
    expect(cancel.data.cancelled).toBe(true);
    expect((await admin.del(`/api/v1/training/${id}`)).status).toBe(200);
    expect(await db.attendance.count({ where: { trainingId: id } })).toBe(0);
  });

  it("lists upcoming and past sessions separately", async () => {
    const up = await player.get("/api/v1/training?when=upcoming");
    const past = await player.get("/api/v1/training?when=past");
    expect(up.data.items.every((t: { endsAt: string }) => new Date(t.endsAt) >= new Date())).toBe(
      true,
    );
    expect(past.data.items.every((t: { endsAt: string }) => new Date(t.endsAt) < new Date())).toBe(
      true,
    );
    expect(past.data.total).toBeGreaterThanOrEqual(3);
  });
});

describe("matches & statistics", () => {
  it("create → score → complete (notifies) → stats → team stats → delete", async () => {
    const m = await admin.post("/api/v1/matches", {
      opponentName: "Crud United",
      location: "Stadium",
      startsAt: future(1),
    });
    expect(m.status).toBe(201);
    const id = m.data.id;
    const players = await db.player.findMany({ where: { status: "ACTIVE" }, take: 2 });

    const before = await db.notification.count({
      where: { user: { email: users.player }, type: "MATCH" },
    });
    const done = await admin.patch(`/api/v1/matches/${id}`, {
      status: "COMPLETED",
      ourScore: 15,
      theirScore: 10,
    });
    expect(done.data).toMatchObject({ status: "COMPLETED", ourScore: 15, theirScore: 10 });
    expect(
      await db.notification.count({
        where: { user: { email: users.player }, type: "MATCH", title: { contains: "15–10" } },
      }),
    ).toBe(1);
    expect(before).toBeGreaterThanOrEqual(0);

    expect((await admin.patch(`/api/v1/matches/${id}`, { ourScore: -1 })).status).toBe(422);
    expect((await admin.patch(`/api/v1/matches/${id}`, { tournamentId: "nope" })).status).toBe(422);

    const s = await admin.put(`/api/v1/matches/${id}/stats`, {
      stats: [
        { playerId: players[0]!.id, goals: 3, assists: 2, blocks: 1, catches: 12 },
        { playerId: players[1]!.id, goals: 1, assists: 4, turnovers: 2 },
      ],
    });
    expect(s.status).toBe(200);
    expect(s.data).toHaveLength(2);
    expect(
      (
        await admin.put(`/api/v1/matches/${id}/stats`, {
          stats: [{ playerId: players[0]!.id, goals: -2 }],
        })
      ).status,
    ).toBe(422);

    const ps = await admin.get(`/api/v1/players/${players[0]!.id}/stats`);
    expect(ps.data.goals).toBeGreaterThanOrEqual(3);

    const ts = await admin.get("/api/v1/stats");
    expect(ts.data.record.played).toBeGreaterThanOrEqual(4);
    expect(ts.data.leaderboard.length).toBeGreaterThan(0);

    expect((await admin.del(`/api/v1/matches/${id}`)).status).toBe(204);
    expect(await db.matchStatistic.count({ where: { matchId: id } })).toBe(0);
  });

  it("filters upcoming vs past", async () => {
    const up = await player.get("/api/v1/matches?when=upcoming");
    expect(
      up.data.items.every((m: { status: string }) => ["SCHEDULED", "LIVE"].includes(m.status)),
    ).toBe(true);
    const done = await player.get("/api/v1/matches?status=COMPLETED");
    expect(done.data.items.every((m: { status: string }) => m.status === "COMPLETED")).toBe(true);
  });
});

describe("tournaments", () => {
  it("create → entrants → fixtures → update → delete", async () => {
    const t = await admin.post("/api/v1/tournaments", {
      name: `Crud Cup ${uniq()}`,
      organizer: "Org",
      location: "City",
      startDate: "2027-01-10",
      endDate: "2027-01-11",
    });
    expect(t.status).toBe(201);
    const id = t.data.id;
    expect(
      (
        await admin.post("/api/v1/tournaments", {
          name: "Bad",
          location: "X",
          startDate: "2027-01-10",
          endDate: "2027-01-01",
        })
      ).status,
    ).toBe(422);

    const e = await admin.post(`/api/v1/tournaments/${id}/entrants`, { name: "Rivals", pool: "A" });
    expect(e.status).toBe(201);
    expect(
      (await admin.post(`/api/v1/tournaments/${id}/entrants`, { name: "Rivals" })).status,
    ).toBe(409);

    const m = await admin.post("/api/v1/matches", {
      opponentName: "Rivals",
      location: "City",
      startsAt: "2027-01-10T05:00:00.000Z",
      tournamentId: id,
      round: "Pool A",
    });
    expect(m.status).toBe(201);
    const detail = await player.get(`/api/v1/tournaments/${id}`);
    expect(detail.data.entrants).toHaveLength(1);
    expect(detail.data.matches).toHaveLength(1);

    expect((await admin.patch(`/api/v1/tournaments/${id}`, { endDate: "2027-01-01" })).status).toBe(
      422,
    );
    expect(
      (await admin.patch(`/api/v1/tournaments/${id}`, { organizer: "New Org" })).data.organizer,
    ).toBe("New Org");

    expect((await admin.del(`/api/v1/tournaments/${id}/entrants/${e.data.id}`)).status).toBe(204);
    expect((await admin.del(`/api/v1/tournaments/${id}`)).status).toBe(204);
    // Matches survive, unlinked.
    expect(
      (await db.match.findUniqueOrThrow({ where: { id: m.data.id } })).tournamentId,
    ).toBeNull();
  });
});

describe("announcements & notifications", () => {
  it("create notifies the team; pin; update; delete", async () => {
    const title = `Crud news ${uniq()}`;
    const a = await admin.post("/api/v1/announcements", { title, body: "Hello team" });
    expect(a.status).toBe(201);
    expect((await admin.post("/api/v1/announcements", { title: "", body: "" })).status).toBe(422);

    const inbox = await player.get("/api/v1/notifications?unread=true");
    const n = inbox.data.items.find((x: { title: string }) => x.title === title);
    expect(n).toBeTruthy();
    expect(inbox.data.unread).toBeGreaterThan(0);
    // the author isn't notified of their own post
    expect(
      await db.notification.count({ where: { user: { email: users.teamAdmin }, title } }),
    ).toBe(0);

    expect((await player.patch(`/api/v1/notifications/${n.id}`, {})).status).toBe(204);
    expect((await player.post("/api/v1/notifications/read-all")).status).toBe(200);
    expect((await player.get("/api/v1/notifications")).data.unread).toBe(0);
    expect((await player.del(`/api/v1/notifications/${n.id}`)).status).toBe(204);

    const pinned = await admin.patch(`/api/v1/announcements/${a.data.id}`, { pinned: true });
    expect(pinned.data.pinned).toBe(true);
    const list = await player.get("/api/v1/announcements");
    expect(list.data.items[0].pinned).toBe(true);
    expect((await admin.del(`/api/v1/announcements/${a.data.id}`)).status).toBe(204);
    expect((await player.get(`/api/v1/announcements/${a.data.id}`)).status).toBe(404);
  });
});

describe("media", () => {
  it("player uploads go to approval; admin approves; owner/admin can delete", async () => {
    const coach = await loginAs(users.coach);
    const p = await player.post("/api/v1/media", {
      type: "PHOTO",
      url: "https://example.com/team.jpg",
      caption: "Huddle",
    });
    expect(p.status).toBe(201);
    expect(p.data.approved).toBe(false);
    expect(
      (await player.get("/api/v1/media")).data.items.some(
        (m: { id: string }) => m.id === p.data.id,
      ),
    ).toBe(true);
    expect(
      (await coach.get("/api/v1/media")).data.items.some((m: { id: string }) => m.id === p.data.id),
    ).toBe(false);

    expect((await player.patch(`/api/v1/media/${p.data.id}`, { approved: true })).status).toBe(403);
    expect(
      (await admin.get("/api/v1/media?pending=true")).data.items.some(
        (m: { id: string }) => m.id === p.data.id,
      ),
    ).toBe(true);
    expect(
      (await admin.patch(`/api/v1/media/${p.data.id}`, { approved: true })).data.approved,
    ).toBe(true);
    expect(
      (await coach.get("/api/v1/media")).data.items.some((m: { id: string }) => m.id === p.data.id),
    ).toBe(true);

    expect((await coach.del(`/api/v1/media/${p.data.id}`)).status).toBe(403);
    expect(
      (await player.post("/api/v1/media", { type: "PHOTO", url: "http://insecure.example/a.jpg" }))
        .status,
    ).toBe(422);
    expect((await player.del(`/api/v1/media/${p.data.id}`)).status).toBe(204);

    const a = await admin.post("/api/v1/media", {
      type: "VIDEO",
      url: "https://www.youtube.com/watch?v=abc",
    });
    expect(a.data.approved).toBe(true);
    expect((await admin.del(`/api/v1/media/${a.data.id}`)).status).toBe(204);
  });
});

describe("settings, users & dashboard", () => {
  it("super admin updates settings with validation", async () => {
    const sa = await loginAs(users.superAdmin);
    expect((await sa.patch("/api/v1/settings", { timezone: "Not/AZone" })).status).toBe(422);
    expect((await sa.patch("/api/v1/settings", { primaryColor: "red" })).status).toBe(422);
    const ok = await sa.patch("/api/v1/settings", { timezone: "Asia/Kolkata", primaryColor: "" });
    expect(ok.data).toMatchObject({
      timezone: "Asia/Kolkata",
      primaryColor: null,
      teamName: "JUMBISH",
    });
    expect((await player.get("/api/v1/settings")).status).toBe(200);
  });

  it("users: list, search, update, resend invite, delete", async () => {
    const email = `u-${uniq()}@x.com`;
    const c = await admin.post("/api/v1/users", { name: "Search Me", email, role: "PLAYER" });
    expect(
      (
        await admin.post("/api/v1/users", {
          name: "Dup",
          email: email.toUpperCase(),
          role: "PLAYER",
        })
      ).status,
    ).toBe(409);
    const list = await admin.get(`/api/v1/users?q=search%20me`);
    expect(list.data.items[0]).toMatchObject({ email, invitePending: true });
    expect(list.data.items[0].passwordHash).toBeUndefined();
    expect(
      (await admin.patch(`/api/v1/users/${c.data.user.id}`, { name: "Renamed" })).data.name,
    ).toBe("Renamed");
    expect((await admin.post(`/api/v1/users/${c.data.user.id}/invite`)).data.inviteEmailed).toBe(
      true,
    );
    expect((await admin.del(`/api/v1/users/${c.data.user.id}`)).status).toBe(204);
    const self = await db.user.findUniqueOrThrow({ where: { email: users.teamAdmin } });
    expect((await admin.del(`/api/v1/users/${self.id}`)).status).toBe(400);
  });

  it("dashboard returns real, role-scoped figures", async () => {
    const d = await admin.get("/api/v1/dashboard");
    expect(d.status).toBe(200);
    expect(d.data.totalPlayers).toBe(
      await db.player.count({ where: { team: { name: "JUMBISH" } } }),
    );
    expect(d.data.playerLabel).toBe("Players");
    const pd = await player.get("/api/v1/dashboard");
    expect(pd.data.totalPlayers).toBe(1);
    expect(pd.data.playerLabel).toBeNull();
    expect(pd.data.myStats).not.toBeNull();
  });

  it("errors are consistent JSON (bad JSON, unknown id)", async () => {
    const bad = await admin.req("POST", "/api/v1/announcements", undefined, {
      "Content-Type": "application/json",
    });
    expect(bad.status).toBe(422); // empty body → validation
    const r = await fetch(`http://localhost:3200/api/v1/announcements`, {
      method: "POST",
      headers: { Cookie: admin.cookie!, "Content-Type": "application/json" },
      body: "{not json",
    });
    expect(r.status).toBe(400);
    expect((await r.json()).error.code).toBe("BAD_REQUEST");
    const nf = await admin.get("/api/v1/matches/does-not-exist");
    expect(nf.status).toBe(404);
    expect(nf.error).toEqual({ code: "NOT_FOUND", message: "Match not found" });
  });
});
