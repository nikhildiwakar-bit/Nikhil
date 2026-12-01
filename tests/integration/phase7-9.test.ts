import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BASE } from "./config";
import { Client, clearMail, db, loginAs, mails, uniq, users } from "./helpers";

let admin: Client;
let coach: Client;
let player: Client;
beforeAll(async () => {
  admin = await loginAs(users.teamAdmin);
  coach = await loginAs(users.coach);
  player = await loginAs(users.player);
});
afterAll(() => db.$disconnect());

describe("Phase 7: analytics", () => {
  it("returns match margins and 12 weekly attendance buckets", async () => {
    const r = await coach.get("/api/v1/analytics");
    expect(r.status).toBe(200);
    expect(r.data.results.length).toBeGreaterThan(0);
    for (const m of r.data.results) expect(m.margin).toBe(m.ourScore - m.theirScore);
    const times = r.data.results.map((m: { startsAt: string }) => new Date(m.startsAt).getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b)); // oldest first
    expect(r.data.attendance).toHaveLength(12);
    const withData = r.data.attendance.filter((w: { marked: number }) => w.marked > 0);
    expect(withData.length).toBeGreaterThan(0);
    for (const w of withData) expect(w.rate).toBe(Math.round((w.attended / w.marked) * 100));
  });

  it("players only see their own attendance in the trend", async () => {
    const mine = await player.get("/api/v1/analytics");
    const total = mine.data.attendance.reduce(
      (s: number, w: { marked: number }) => s + w.marked,
      0,
    );
    const p = await db.player.findFirstOrThrow({ where: { user: { email: users.player } } });
    const since = new Date(mine.data.attendance[0].week);
    expect(total).toBe(
      await db.attendance.count({
        where: {
          playerId: p.id,
          training: { cancelled: false, startsAt: { gte: since, lte: new Date() } },
        },
      }),
    );
  });
});

describe("Phase 8: notifications by e-mail", () => {
  it("sends e-mail copies only to members who kept the preference on", async () => {
    const coach2 = await loginAs(users.coach2);
    expect(
      (await coach2.patch("/api/auth/account", { emailNotifications: false })).data
        .emailNotifications,
    ).toBe(false);
    expect(
      (await player.patch("/api/auth/account", { emailNotifications: true })).data
        .emailNotifications,
    ).toBe(true);
    expect((await player.patch("/api/auth/account", {})).status).toBe(422);

    await clearMail();
    const title = `Mail test ${uniq()}`;
    await admin.post("/api/v1/announcements", { title, body: "Body text" });
    const sent = (await mails()).filter((m) => m.subject === `JUMBISH: ${title}`);
    const to = sent.map((m) => m.to);
    expect(to).toContain(users.player);
    expect(to).not.toContain(users.coach2); // opted out
    expect(to).not.toContain(users.teamAdmin); // the author
    expect(sent[0]!.text).toContain(`${BASE}/announcements#`);
    await coach2.patch("/api/auth/account", { emailNotifications: true });
  });
});

describe("Phase 8: uploads", () => {
  it("signs Cloudinary uploads with the server secret, for a fixed folder and formats", async () => {
    const r = await player.post("/api/v1/uploads/sign", { purpose: "media" });
    expect(r.status).toBe(200);
    const { allowed_formats, folder, timestamp, signature, apiKey, uploadUrl } = r.data;
    expect(folder).toBe("jumbish/media");
    expect(uploadUrl).toBe("https://api.cloudinary.com/v1_1/jumbish-test/auto/upload");
    expect(apiKey).toBe("test-key");
    expect(r.text).not.toContain("test-secret");
    const expected = createHash("sha1")
      .update(
        `allowed_formats=${allowed_formats}&folder=${folder}&timestamp=${timestamp}test-secret`,
      )
      .digest("hex");
    expect(signature).toBe(expected);
  });

  it("only admins or the player themself may upload a player photo", async () => {
    const me = (await player.get("/api/auth/me")).data;
    const other = await db.player.findFirstOrThrow({ where: { id: { not: me.playerId } } });
    expect(
      (await player.post("/api/v1/uploads/sign", { purpose: "avatar", playerId: me.playerId })).data
        .folder,
    ).toBe("jumbish/avatars");
    expect(
      (await player.post("/api/v1/uploads/sign", { purpose: "avatar", playerId: other.id })).status,
    ).toBe(403);
    expect(
      (await admin.post("/api/v1/uploads/sign", { purpose: "avatar", playerId: other.id })).status,
    ).toBe(200);
    expect((await player.post("/api/v1/uploads/sign", { purpose: "other" })).status).toBe(422);
  });

  it("players can set their photo only to an uploaded image", async () => {
    expect(
      (await player.patch("/api/v1/me/profile", { photoUrl: "https://evil.example/x.png" })).status,
    ).toBe(422);
    const url = "https://res.cloudinary.com/jumbish-test/image/upload/v1/jumbish/avatars/me.jpg";
    expect((await player.patch("/api/v1/me/profile", { photoUrl: url })).data.photoUrl).toBe(url);
  });

  it("filters the gallery by type", async () => {
    await admin.post("/api/v1/media", {
      type: "VIDEO",
      url: "https://www.youtube.com/watch?v=filter",
    });
    await admin.post("/api/v1/media", { type: "PHOTO", url: "https://example.com/filter.jpg" });
    const v = await admin.get("/api/v1/media?type=VIDEO");
    expect(v.data.items.length).toBeGreaterThan(0);
    expect(v.data.items.every((m: { type: string }) => m.type === "VIDEO")).toBe(true);
  });
});

describe("Phase 9: security hardening", () => {
  it("sends CSP, HSTS and no-index headers", async () => {
    const r = await fetch(`${BASE}/login`);
    const csp = r.headers.get("content-security-policy")!;
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("connect-src 'self' https://api.cloudinary.com");
    expect(csp).not.toContain("unsafe-eval");
    expect(r.headers.get("strict-transport-security")).toMatch(/max-age=\d+/);
    expect(r.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(await (await fetch(`${BASE}/robots.txt`)).text()).toContain("Disallow: /");
  });
});
