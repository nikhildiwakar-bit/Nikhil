import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client, clearMail, db, loginAs, tokenFromMail, uniq, users } from "./helpers";
import { PASSWORD } from "./config";

let admin: Client;
let coach: Client;
let player: Client;
beforeAll(async () => {
  admin = await loginAs(users.teamAdmin);
  coach = await loginAs(users.coach);
  player = await loginAs(users.player);
});
afterAll(() => db.$disconnect());

describe("player management (Phase 4)", () => {
  it("allows duplicate jersey numbers, optional joining date and gender", async () => {
    const a = await admin.post("/api/v1/players", {
      fullName: `Twin A ${uniq()}`,
      jerseyNumber: 77,
      gender: "MALE",
    });
    const b = await admin.post("/api/v1/players", {
      fullName: `Twin B ${uniq()}`,
      jerseyNumber: 77,
      gender: "FEMALE",
      joinedAt: "",
    });
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(b.data.player).toMatchObject({ jerseyNumber: 77, joinedAt: null, gender: "FEMALE" });
    expect(
      (await admin.post("/api/v1/players", { fullName: "Bad", gender: "UNKNOWN" })).status,
    ).toBe(422);
  });

  it("filters by gender/position and sorts by name", async () => {
    const f = await admin.get("/api/v1/players?gender=FEMALE&pageSize=100");
    expect(f.data.items.length).toBeGreaterThan(0);
    expect(f.data.items.every((p: { gender: string }) => p.gender === "FEMALE")).toBe(true);
    const h = await admin.get("/api/v1/players?position=HANDLER&pageSize=100");
    expect(h.data.items.every((p: { position: string }) => p.position === "HANDLER")).toBe(true);
    const byName = (await admin.get("/api/v1/players?sort=name&pageSize=100")).data.items.map(
      (p: { fullName: string }) => p.fullName,
    );
    expect(byName).toEqual(
      [...byName].sort((x: string, y: string) => x.localeCompare(y, "en", { sensitivity: "base" })),
    );
    const paged = await admin.get("/api/v1/players?pageSize=5&page=2");
    expect(paged.data.items).toHaveLength(5);
    expect(paged.data.page).toBe(2);
  });

  it("list and detail expose login status but never a password hash", async () => {
    const list = await admin.get("/api/v1/players?pageSize=100");
    expect(list.text).not.toContain("passwordHash");
    expect(list.text).not.toContain("$argon2");
    const linked = list.data.items.find((p: { userId: string | null }) => p.userId);
    expect(linked.account).toBe("ACTIVE");
    const one = await admin.get(`/api/v1/players/${linked.id}`);
    expect(one.data.account).toBe("ACTIVE");
    expect(one.text).not.toContain("$argon2");
  });

  it("creates a login for an existing player and sends the invite", async () => {
    await clearMail();
    const noMail = await admin.post("/api/v1/players", { fullName: "No Email Yet" });
    expect((await admin.post(`/api/v1/players/${noMail.data.player.id}/account`)).status).toBe(400);

    const email = `late-${uniq()}@x.com`;
    await admin.patch(`/api/v1/players/${noMail.data.player.id}`, { email });
    expect((await coach.post(`/api/v1/players/${noMail.data.player.id}/account`)).status).toBe(403);
    const r = await admin.post(`/api/v1/players/${noMail.data.player.id}/account`);
    expect(r.status).toBe(201);
    expect(r.data.inviteEmailed).toBe(true);
    expect((await admin.post(`/api/v1/players/${noMail.data.player.id}/account`)).status).toBe(409);
    expect((await admin.get(`/api/v1/players/${noMail.data.player.id}`)).data.account).toBe(
      "INVITED",
    );

    const { token } = await tokenFromMail(email);
    const c = new Client();
    expect(
      (
        await c.post("/api/auth/reset-password", {
          token,
          password: "LatePass1234",
          confirmPassword: "LatePass1234",
        })
      ).data.redirectTo,
    ).toBe("/me");
    expect((await c.get("/api/auth/me")).data.playerId).toBe(noMail.data.player.id);
  });

  it("bulk import: all-or-nothing with row-level errors; admins only", async () => {
    const tag = uniq();
    const ok = await admin.post("/api/v1/players/import", {
      rows: [
        { fullName: `Import One ${tag}`, jerseyNumber: 7, gender: "MALE" },
        { fullName: `Import Two ${tag}`, jerseyNumber: 7, gender: "MALE", position: "CUTTER" },
      ],
    });
    expect(ok.status).toBe(201);
    expect(ok.data.imported).toBe(2);
    expect(await db.player.count({ where: { fullName: { contains: tag } } })).toBe(2);

    const bad = await admin.post("/api/v1/players/import", {
      rows: [{ fullName: `Good ${tag}x` }, { fullName: "", jerseyNumber: 150 }],
    });
    expect(bad.status).toBe(422);
    expect(bad.error.fieldErrors["rows.1.fullName"]).toBeTruthy();
    expect(bad.error.fieldErrors["rows.1.jerseyNumber"]).toBeTruthy();
    expect(await db.player.count({ where: { fullName: `Good ${tag}x` } })).toBe(0);

    expect((await admin.post("/api/v1/players/import", { rows: [] })).status).toBe(422);
    expect((await coach.post("/api/v1/players/import", { rows: [{ fullName: "X" }] })).status).toBe(
      403,
    );
    expect(
      (await player.post("/api/v1/players/import", { rows: [{ fullName: "X" }] })).status,
    ).toBe(403);
  });

  it("players edit only their own contact details", async () => {
    const r = await player.patch("/api/v1/me/profile", {
      phone: "+91 90000 11111",
      emergencyContact: "Parent, +91 90000 22222",
      jerseyNumber: 5,
      fullName: "Hacked",
    });
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({
      phone: "+91 90000 11111",
      emergencyContact: "Parent, +91 90000 22222",
    });
    expect(r.data.fullName).not.toBe("Hacked"); // non-contact fields are ignored
    expect((await player.patch("/api/v1/me/profile", { email: "not-an-email" })).status).toBe(422);
    expect((await admin.patch("/api/v1/me/profile", { phone: "1" })).status).toBe(400); // admin has no player profile
    expect(
      (
        await player.patch("/api/v1/players/" + (await player.get("/api/auth/me")).data.playerId, {
          phone: "1",
        })
      ).status,
    ).toBe(403);
  });
});

describe("coach management (Phase 4)", () => {
  it("creates a profile-only coach, then a login later", async () => {
    await clearMail();
    const c = await admin.post("/api/v1/coaches", {
      fullName: `Profile Coach ${uniq()}`,
      phone: "+91 98888 00000",
      responsibilities: "Head coach",
    });
    expect(c.status).toBe(201);
    expect(c.data.coach.userId).toBeNull();
    expect(c.data.inviteEmailed).toBeUndefined();
    const id = c.data.coach.id;

    expect((await admin.get(`/api/v1/coaches/${id}`)).data.account).toBe("NONE");
    // Players see the public profile only.
    const asPlayer = (await player.get("/api/v1/coaches")).data.find(
      (x: { id: string }) => x.id === id,
    );
    expect(asPlayer.phone).toBeNull();
    expect(asPlayer.account).toBeUndefined();
    expect((await player.get(`/api/v1/coaches/${id}`)).data.phone).toBeNull();

    expect((await admin.post(`/api/v1/coaches/${id}/account`)).status).toBe(400); // no e-mail yet
    const email = `pc-${uniq()}@x.com`;
    await admin.patch(`/api/v1/coaches/${id}`, { email });
    const acc = await admin.post(`/api/v1/coaches/${id}/account`);
    expect(acc.status).toBe(201);
    expect((await admin.post(`/api/v1/coaches/${id}/account`)).status).toBe(409);
    const { token } = await tokenFromMail(email);
    const c2 = new Client();
    const accept = await c2.post("/api/auth/reset-password", {
      token,
      password: "CoachPass1234",
      confirmPassword: "CoachPass1234",
    });
    expect(accept.data.redirectTo).toBe("/training");
    expect((await c2.get("/api/auth/me")).data.coachId).toBe(id);

    expect((await admin.del(`/api/v1/coaches/${id}`)).status).toBe(204);
    expect(await db.user.findUnique({ where: { email } })).toBeNull();
  });

  it("requires an e-mail when creating a coach with a login", async () => {
    const r = await admin.post("/api/v1/coaches", { fullName: "X", createAccount: true });
    expect(r.status).toBe(422);
    expect(r.error.fieldErrors.email).toBeTruthy();
  });

  it("deletes a profile-only coach", async () => {
    const c = await admin.post("/api/v1/coaches", { fullName: "Temp Coach" });
    expect((await admin.del(`/api/v1/coaches/${c.data.coach.id}`)).status).toBe(204);
    expect(await db.coach.findUnique({ where: { id: c.data.coach.id } })).toBeNull();
  });
});

describe("account self-service (Phase 4)", () => {
  it("renames the signed-in user", async () => {
    const c = await loginAs(users.coach2);
    const r = await c.patch("/api/auth/account", { name: "Renamed Coach" });
    expect(r.data.name).toBe("Renamed Coach");
    expect((await c.patch("/api/auth/account", { name: "" })).status).toBe(422);
    expect((await new Client().patch("/api/auth/account", { name: "x" })).status).toBe(401);
  });

  it("changes password: needs the current one, signs out other sessions", async () => {
    const email = `cp-${uniq()}@x.com`;
    await clearMail();
    await admin.post("/api/v1/users", { name: "Changer", email, role: "PLAYER" });
    const { token } = await tokenFromMail(email);
    const a = new Client();
    await a.post("/api/auth/reset-password", {
      token,
      password: "FirstPass123",
      confirmPassword: "FirstPass123",
    });
    const b = await loginAs(email, "FirstPass123");

    const wrong = await a.post("/api/auth/change-password", {
      currentPassword: "nope",
      password: "SecondPass123",
      confirmPassword: "SecondPass123",
    });
    expect(wrong.status).toBe(422);
    expect(wrong.error.fieldErrors.currentPassword).toBeTruthy();
    expect(
      (
        await a.post("/api/auth/change-password", {
          currentPassword: "FirstPass123",
          password: "FirstPass123",
          confirmPassword: "FirstPass123",
        })
      ).status,
    ).toBe(422);

    const ok = await a.post("/api/auth/change-password", {
      currentPassword: "FirstPass123",
      password: "SecondPass123",
      confirmPassword: "SecondPass123",
    });
    expect(ok.status).toBe(200);
    expect((await a.get("/api/auth/me")).status).toBe(200); // this browser got a fresh session
    expect((await b.get("/api/auth/me")).status).toBe(401); // other device signed out
    expect(
      (await new Client().post("/api/auth/login", { email, password: "FirstPass123" })).status,
    ).toBe(401);
    expect(
      (await new Client().post("/api/auth/login", { email, password: "SecondPass123" })).status,
    ).toBe(200);
  });
});

describe("seed safety", () => {
  it("the demo Super Admin password still works for test accounts", async () => {
    expect(
      (await new Client().post("/api/auth/login", { email: users.superAdmin, password: PASSWORD }))
        .status,
    ).toBe(200);
  });
});
