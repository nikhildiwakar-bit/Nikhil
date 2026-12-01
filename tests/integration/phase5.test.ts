import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client, db, loginAs, uniq, users } from "./helpers";

let admin: Client;
let coach: Client;
let player: Client;
const inHours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();

beforeAll(async () => {
  admin = await loginAs(users.teamAdmin);
  coach = await loginAs(users.coach);
  player = await loginAs(users.player);
});
afterAll(() => db.$disconnect());

describe("weekly training series", () => {
  it("creates N weekly sessions with one notification, and deletes 'this and later'", async () => {
    const title = `Series ${uniq()}`;
    const notifBefore = await db.notification.count({
      where: { user: { email: users.player }, type: "TRAINING" },
    });
    const r = await coach.post("/api/v1/training", {
      title,
      location: "Ground",
      startsAt: inHours(30),
      endsAt: inHours(32),
      repeatWeeks: 4,
    });
    expect(r.status).toBe(201);
    expect(r.data.sessionsCreated).toBe(4);
    const sessions = await db.trainingSession.findMany({
      where: { title },
      orderBy: { startsAt: "asc" },
    });
    expect(sessions).toHaveLength(4);
    expect(new Set(sessions.map((s) => s.seriesId)).size).toBe(1);
    expect(sessions[0]!.seriesId).toBeTruthy();
    expect(sessions[1]!.startsAt.getTime() - sessions[0]!.startsAt.getTime()).toBe(7 * 86400_000);
    expect(
      await db.notification.count({ where: { user: { email: users.player }, type: "TRAINING" } }),
    ).toBe(notifBefore + 1);

    expect((await player.del(`/api/v1/training/${sessions[1]!.id}?scope=series`)).status).toBe(403);
    const del = await admin.del(`/api/v1/training/${sessions[1]!.id}?scope=series`);
    expect(del.status).toBe(200);
    expect(del.data.deleted).toBe(3);
    expect(await db.trainingSession.count({ where: { title } })).toBe(1);
  });

  it("limits the series length", async () => {
    const r = await admin.post("/api/v1/training", {
      title: "Too long",
      location: "X",
      startsAt: inHours(30),
      endsAt: inHours(31),
      repeatWeeks: 30,
    });
    expect(r.status).toBe(422);
    expect(r.error.fieldErrors.repeatWeeks).toBeTruthy();
  });
});

describe("RSVP", () => {
  it("players answer, change and clear their RSVP; totals are visible", async () => {
    const t = await admin.post("/api/v1/training", {
      title: `RSVP ${uniq()}`,
      location: "Ground",
      startsAt: inHours(20),
      endsAt: inHours(22),
    });
    const id = t.data.id;
    const going = await player.put(`/api/v1/training/${id}/rsvp`, {
      status: "GOING",
      note: "Will be 10 min late",
    });
    expect(going.status).toBe(200);
    expect(going.data).toMatchObject({ status: "GOING", note: "Will be 10 min late" });

    const mine = (await player.get("/api/v1/training?when=upcoming&pageSize=100")).data.items.find(
      (x: { id: string }) => x.id === id,
    );
    expect(mine.myRsvp).toBe("GOING");
    expect(mine.rsvpCounts).toEqual({ GOING: 1, MAYBE: 0, NOT_GOING: 0 });

    expect((await player.put(`/api/v1/training/${id}/rsvp`, { status: "MAYBE" })).data.status).toBe(
      "MAYBE",
    );
    expect(await db.rsvp.count({ where: { trainingId: id } })).toBe(1); // upsert, not duplicate

    const roster = await coach.get(`/api/v1/training/${id}/attendance`);
    const me = await player.get("/api/auth/me");
    expect(roster.data.find((r: { id: string }) => r.id === me.data.playerId).rsvp).toMatchObject({
      status: "MAYBE",
    });

    expect((await player.req("DELETE", `/api/v1/training/${id}/rsvp`)).status).toBe(204);
    expect(await db.rsvp.count({ where: { trainingId: id } })).toBe(0);
  });

  it("rejects invalid, closed or non-player RSVPs", async () => {
    const t = await admin.post("/api/v1/training", {
      title: `RSVP2 ${uniq()}`,
      location: "Ground",
      startsAt: inHours(20),
      endsAt: inHours(22),
    });
    const id = t.data.id;
    expect((await player.put(`/api/v1/training/${id}/rsvp`, { status: "YES" })).status).toBe(422);
    expect((await admin.put(`/api/v1/training/${id}/rsvp`, { status: "GOING" })).status).toBe(400);
    await admin.patch(`/api/v1/training/${id}`, { cancelled: true });
    expect(
      (await player.put(`/api/v1/training/${id}/rsvp`, { status: "GOING" })).error.message,
    ).toMatch(/cancelled/);
    const past = await db.trainingSession.findFirstOrThrow({
      where: { startsAt: { lt: new Date() } },
    });
    expect(
      (await player.put(`/api/v1/training/${past.id}/rsvp`, { status: "GOING" })).error.message,
    ).toMatch(/closed/);
    expect(
      (await new Client().put(`/api/v1/training/${id}/rsvp`, { status: "GOING" })).status,
    ).toBe(401);
  });
});

describe("attendance report", () => {
  it("admin sees every player with counts and rates", async () => {
    const r = await admin.get("/api/v1/attendance/report");
    expect(r.status).toBe(200);
    expect(r.data.sessions).toBeGreaterThanOrEqual(3);
    const withData = r.data.rows.filter((x: { marked: number }) => x.marked > 0);
    expect(withData.length).toBeGreaterThan(5);
    const row = withData[0];
    expect(row.marked).toBe(row.PRESENT + row.LATE + row.EXCUSED + row.ABSENT);
    expect(row.rate).toBe(Math.round(((row.PRESENT + row.LATE) / row.marked) * 100));
  });

  it("coach sees only assigned players; player sees only themself", async () => {
    const coachRow = await db.coach.findFirstOrThrow({
      where: { user: { email: users.coach } },
      include: { players: { where: { status: { not: "ALUMNI" } } } },
    });
    const c = await coach.get("/api/v1/attendance/report");
    expect(c.data.rows.map((x: { player: { id: string } }) => x.player.id).sort()).toEqual(
      coachRow.players.map((p) => p.id).sort(),
    );
    const p = await player.get("/api/v1/attendance/report");
    expect(p.data.rows).toHaveLength(1);
  });

  it("honours the date range and validates it", async () => {
    const future = await admin.get("/api/v1/attendance/report?from=2030-01-01&to=2030-02-01");
    expect(future.data.sessions).toBe(0);
    expect(
      (await admin.get("/api/v1/attendance/report?from=2026-05-10&to=2026-05-01")).status,
    ).toBe(422);
  });
});
