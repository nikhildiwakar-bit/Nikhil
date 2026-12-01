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

async function newMatch(startsInHours = 2) {
  const r = await admin.post("/api/v1/matches", {
    opponentName: `Live ${uniq()}`,
    location: "Field 6",
    startsAt: inHours(startsInHours),
  });
  return r.data.id as string;
}

describe("live scoring", () => {
  it("coach scores: first point starts the match; can't go below zero; players can't score", async () => {
    const id = await newMatch();
    const first = await coach.post(`/api/v1/matches/${id}/score`, { team: "us", delta: 1 });
    expect(first.status).toBe(200);
    expect(first.data).toMatchObject({ status: "LIVE", ourScore: 1, theirScore: 0 });
    expect(
      (await coach.post(`/api/v1/matches/${id}/score`, { team: "them", delta: -1 })).status,
    ).toBe(400);
    expect((await coach.post(`/api/v1/matches/${id}/score`, { team: "us", delta: 2 })).status).toBe(
      422,
    );
    expect(
      (await player.post(`/api/v1/matches/${id}/score`, { team: "us", delta: 1 })).status,
    ).toBe(403);
    // A coach still can't edit match details.
    expect((await coach.patch(`/api/v1/matches/${id}`, { location: "X" })).status).toBe(403);
  });

  it("simultaneous taps are never lost (atomic increments)", async () => {
    const id = await newMatch();
    await coach.post(`/api/v1/matches/${id}/status`, { status: "LIVE" });
    await Promise.all(
      Array.from({ length: 10 }, () =>
        coach.post(`/api/v1/matches/${id}/score`, { team: "us", delta: 1 }),
      ),
    );
    await Promise.all(
      Array.from({ length: 4 }, () =>
        admin.post(`/api/v1/matches/${id}/score`, { team: "them", delta: 1 }),
      ),
    );
    const m = await db.match.findUniqueOrThrow({ where: { id } });
    expect([m.ourScore, m.theirScore]).toEqual([10, 4]);
  });

  it("finishing notifies the team, locks the score, and can be reopened", async () => {
    const id = await newMatch();
    await coach.post(`/api/v1/matches/${id}/score`, { team: "us", delta: 1 });
    const fin = await coach.post(`/api/v1/matches/${id}/status`, { status: "COMPLETED" });
    expect(fin.data.status).toBe("COMPLETED");
    const opp = fin.data.opponentName;
    expect(
      await db.notification.count({
        where: { user: { email: users.player }, title: { contains: `Final vs ${opp} 1–0` } },
      }),
    ).toBe(1);
    expect((await coach.post(`/api/v1/matches/${id}/score`, { team: "us", delta: 1 })).status).toBe(
      400,
    );
    expect((await coach.post(`/api/v1/matches/${id}/status`, { status: "LIVE" })).data.status).toBe(
      "LIVE",
    );
    expect(
      (await coach.post(`/api/v1/matches/${id}/score`, { team: "us", delta: 1 })).data.ourScore,
    ).toBe(2);
    expect((await coach.post(`/api/v1/matches/${id}/status`, { status: "CANCELLED" })).status).toBe(
      422,
    );
  });

  it("a live match stays under 'upcoming' after its start time", async () => {
    const r = await admin.post("/api/v1/matches", {
      opponentName: `Started ${uniq()}`,
      location: "F1",
      startsAt: inHours(-1),
    });
    await coach.post(`/api/v1/matches/${r.data.id}/status`, { status: "LIVE" });
    const up = await player.get("/api/v1/matches?when=upcoming&pageSize=100");
    expect(up.data.items.some((m: { id: string }) => m.id === r.data.id)).toBe(true);
    const past = await player.get("/api/v1/matches?when=past&pageSize=100");
    expect(past.data.items.some((m: { id: string }) => m.id === r.data.id)).toBe(false);
  });
});

describe("match availability", () => {
  it("players answer; coaches see who's available; closes when the match starts", async () => {
    const id = await newMatch(48);
    const r = await player.put(`/api/v1/matches/${id}/availability`, {
      status: "GOING",
      note: "Back from injury",
    });
    expect(r.status).toBe(200);
    const list = await player.get("/api/v1/matches?when=upcoming&pageSize=100");
    const row = list.data.items.find((m: { id: string }) => m.id === id);
    expect(row.myAvailability).toBe("GOING");
    expect(row.availabilityCounts.GOING).toBe(1);

    const forCoach = await coach.get(`/api/v1/matches/${id}/availability`);
    const me = await player.get("/api/auth/me");
    expect(
      forCoach.data.find((p: { id: string }) => p.id === me.data.playerId).availability,
    ).toMatchObject({ status: "GOING", note: "Back from injury" });
    expect((await player.get(`/api/v1/matches/${id}/availability`)).data).toHaveLength(1);

    expect(
      (await admin.put(`/api/v1/matches/${id}/availability`, { status: "GOING" })).status,
    ).toBe(400);
    expect((await player.req("DELETE", `/api/v1/matches/${id}/availability`)).status).toBe(204);

    await coach.post(`/api/v1/matches/${id}/status`, { status: "LIVE" });
    expect(
      (await player.put(`/api/v1/matches/${id}/availability`, { status: "MAYBE" })).error.message,
    ).toMatch(/closed/);
  });
});
