import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BASE } from "./config";
import { Client, db, loginAs, uniq, users } from "./helpers";

let admin: Client;
let coach: Client;
let player: Client;
let squad: string[]; // the coach's assigned, active players
const inHours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();

beforeAll(async () => {
  admin = await loginAs(users.teamAdmin);
  coach = await loginAs(users.coach);
  player = await loginAs(users.player);
  const c = await db.coach.findFirstOrThrow({
    where: { user: { email: users.coach } },
    include: { players: { where: { status: "ACTIVE" } } },
  });
  squad = c.players.map((p) => p.id);
});
afterAll(() => db.$disconnect());

async function newMatch(tournamentId?: string) {
  const r = await admin.post("/api/v1/matches", {
    opponentName: `Stats ${uniq()}`,
    location: "F1",
    startsAt: inHours(1),
    tournamentId,
  });
  return r.data.id as string;
}
const line = (matchId: string, playerId: string) =>
  db.matchStatistic.findUnique({ where: { matchId_playerId: { matchId, playerId } } });

describe("live stat tracker", () => {
  it("credits the line with O/D points and updates the score", async () => {
    const id = await newMatch();
    const l = squad.slice(0, 5);
    const p1 = await coach.post(`/api/v1/matches/${id}/track/point`, {
      line: l,
      start: "O",
      scoredBy: "us",
    });
    expect(p1.status).toBe(200);
    expect(p1.data.match).toMatchObject({ ourScore: 1, theirScore: 0, status: "LIVE" });
    await coach.post(`/api/v1/matches/${id}/track/point`, {
      line: l.slice(0, 3),
      start: "D",
      scoredBy: "them",
    });
    expect(await line(id, l[0]!)).toMatchObject({
      pointsPlayed: 2,
      oPoints: 1,
      dPoints: 1,
      played: true,
    });
    expect(await line(id, l[4]!)).toMatchObject({ pointsPlayed: 1, oPoints: 1, dPoints: 0 });
    const m = await db.match.findUniqueOrThrow({ where: { id } });
    expect([m.ourScore, m.theirScore]).toEqual([1, 1]);
  });

  it("records player actions, and undo reverses exactly the last one", async () => {
    const id = await newMatch();
    const p = squad[0]!;
    for (const stat of [
      "goals",
      "hucks",
      "skies",
      "drops",
      "turnovers",
      "blocks",
      "assists",
      "catches",
    ]) {
      expect(
        (await coach.post(`/api/v1/matches/${id}/track/stat`, { playerId: p, stat })).status,
      ).toBe(200);
    }
    expect(await line(id, p)).toMatchObject({
      goals: 1,
      hucks: 1,
      skies: 1,
      drops: 1,
      turnovers: 1,
      blocks: 1,
      assists: 1,
      catches: 1,
    });
    const u = await coach.post(`/api/v1/matches/${id}/track/undo`);
    expect(u.status).toBe(200);
    expect(await line(id, p)).toMatchObject({ catches: 0, assists: 1 });

    await coach.post(`/api/v1/matches/${id}/track/point`, {
      line: [p],
      start: "O",
      scoredBy: "us",
    });
    await coach.post(`/api/v1/matches/${id}/track/undo`);
    expect(await line(id, p)).toMatchObject({ pointsPlayed: 0, oPoints: 0 });
    expect((await db.match.findUniqueOrThrow({ where: { id } })).ourScore).toBe(0);
  });

  it("never loses simultaneous taps", async () => {
    const id = await newMatch();
    await Promise.all(
      Array.from({ length: 10 }, () =>
        coach.post(`/api/v1/matches/${id}/track/stat`, { playerId: squad[1], stat: "catches" }),
      ),
    );
    expect((await line(id, squad[1]!))?.catches).toBe(10);
    expect(await db.statEvent.count({ where: { matchId: id } })).toBe(10);
  });

  it("validates input and permissions", async () => {
    const id = await newMatch();
    const eight = await db.player.findMany({ take: 8, select: { id: true } });
    expect(
      (
        await admin.post(`/api/v1/matches/${id}/track/point`, {
          line: eight.map((p) => p.id),
          start: "O",
          scoredBy: "us",
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await coach.post(`/api/v1/matches/${id}/track/point`, {
          line: [],
          start: "O",
          scoredBy: "us",
        })
      ).status,
    ).toBe(422);
    expect(
      (await coach.post(`/api/v1/matches/${id}/track/stat`, { playerId: squad[0], stat: "dunks" }))
        .status,
    ).toBe(422);
    expect(
      (await player.post(`/api/v1/matches/${id}/track/stat`, { playerId: squad[0], stat: "goals" }))
        .status,
    ).toBe(403);
    const outsider = await db.player.findFirstOrThrow({
      where: { id: { notIn: squad }, coaches: { none: { user: { email: users.coach } } } },
    });
    expect(
      (
        await coach.post(`/api/v1/matches/${id}/track/stat`, {
          playerId: outsider.id,
          stat: "goals",
        })
      ).status,
    ).toBe(403);
    expect((await coach.post(`/api/v1/matches/${id}/track/undo`)).status).toBe(400); // nothing yet
    await coach.post(`/api/v1/matches/${id}/status`, { status: "COMPLETED" });
    expect(
      (await coach.post(`/api/v1/matches/${id}/track/stat`, { playerId: squad[0], stat: "goals" }))
        .status,
    ).toBe(400);
  });
});

describe("performance statistics", () => {
  it("totals every player across a tournament, with plus/minus", async () => {
    const t = await admin.post("/api/v1/tournaments", {
      name: `Perf Cup ${uniq()}`,
      location: "X",
      startDate: "2026-12-04",
      endDate: "2026-12-06",
    });
    const m1 = await newMatch(t.data.id);
    const m2 = await newMatch(t.data.id);
    const p = squad[2]!;
    for (const [m, s] of [
      [m1, "goals"],
      [m1, "goals"],
      [m2, "assists"],
      [m2, "turnovers"],
      [m2, "hucks"],
    ] as const) {
      await coach.post(`/api/v1/matches/${m}/track/stat`, { playerId: p, stat: s });
    }
    await coach.post(`/api/v1/matches/${m1}/track/point`, {
      line: [p],
      start: "D",
      scoredBy: "us",
    });
    const r = await admin.get(`/api/v1/performance?tournamentId=${t.data.id}`);
    expect(r.status).toBe(200);
    expect(r.data.matchCount).toBe(2);
    const row = r.data.rows.find((x: { player: { id: string } }) => x.player.id === p);
    expect(row).toMatchObject({
      matches: 2,
      goals: 2,
      assists: 1,
      turnovers: 1,
      hucks: 1,
      pointsPlayed: 1,
      dPoints: 1,
      plusMinus: 2,
    });
    expect(r.data.rows[0].plusMinus).toBeGreaterThanOrEqual(row.plusMinus); // default sort

    const one = await admin.get(`/api/v1/performance?matchId=${m2}`);
    expect(one.data.rows.find((x: { player: { id: string } }) => x.player.id === p)).toMatchObject({
      matches: 1,
      goals: 0,
      assists: 1,
    });
    const byGoals = await admin.get(`/api/v1/performance?sort=goals`);
    const goals = byGoals.data.rows.map((x: { goals: number }) => x.goals);
    expect(goals).toEqual([...goals].sort((a: number, b: number) => b - a));
  });

  it("players see only their own row", async () => {
    const r = await player.get("/api/v1/performance");
    expect(r.data.rows).toHaveLength(1);
  });

  it("manual corrections keep points played = O + D", async () => {
    const id = await newMatch();
    const r = await admin.put(`/api/v1/matches/${id}/stats`, {
      stats: [{ playerId: squad[3], oPoints: 4, dPoints: 3, hucks: 2, skies: 1, drops: 1 }],
    });
    expect(r.status).toBe(200);
    expect(await line(id, squad[3]!)).toMatchObject({
      pointsPlayed: 7,
      oPoints: 4,
      dPoints: 3,
      hucks: 2,
      skies: 1,
      drops: 1,
    });
  });

  it("exports CSV for Google Sheets, safely", async () => {
    const evil = await admin.post("/api/v1/players", { fullName: `=HYPERLINK("x") ${uniq()}` });
    const id = await newMatch();
    await admin.post(`/api/v1/matches/${id}/track/stat`, {
      playerId: evil.data.player.id,
      stat: "goals",
    });
    const r = await fetch(`${BASE}/api/v1/performance/export?matchId=${id}`, {
      headers: { Cookie: admin.cookie! },
    });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toContain("text/csv");
    expect(r.headers.get("content-disposition")).toMatch(
      /attachment; filename="jumbish-vs-stats-[a-z0-9-]+\.csv"/,
    );
    const text = (await r.text()).replace(/^﻿/, "");
    const [header, ...rows] = text.trim().split("\r\n");
    expect(header).toBe(
      "Player,Jersey,Matches,Points played,O points,D points,Goals,Assists,Blocks,Hucks,Skies,Catches,Drops,Turnovers,Plus/minus",
    );
    const evilRow = rows.find((l) => l.includes("HYPERLINK"))!;
    expect(evilRow.startsWith(`"'=HYPERLINK`)).toBe(true); // can't run as a formula
    expect((await new Client().get("/api/v1/performance/export")).status).toBe(401);
  });
});
