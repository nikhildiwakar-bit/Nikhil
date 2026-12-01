import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { BASE, PASSWORD } from "./config";
import { Client, clearMail, db, loginAs, mails, tokenFromMail, uniq, users } from "./helpers";

afterAll(() => db.$disconnect());
beforeEach(() => clearMail());

describe("login", () => {
  it("rejects a wrong password with a generic message", async () => {
    const c = new Client();
    const r = await c.post("/api/auth/login", {
      email: users.superAdmin,
      password: "wrong-password-1",
    });
    expect(r.status).toBe(401);
    expect(r.error.message).toBe("Incorrect e-mail or password");
    expect(c.cookie).toBeNull();
  });

  it("gives the same answer for unknown accounts (no enumeration)", async () => {
    const r = await new Client().post("/api/auth/login", {
      email: `nobody-${uniq()}@x.com`,
      password: "whatever123",
    });
    expect(r.status).toBe(401);
    expect(r.error.message).toBe("Incorrect e-mail or password");
  });

  it("validates input", async () => {
    const r = await new Client().post("/api/auth/login", { email: "not-an-email", password: "" });
    expect(r.status).toBe(422);
    expect(r.error.fieldErrors.email).toBeTruthy();
    expect(r.error.fieldErrors.password).toBeTruthy();
  });

  it("sets a secure, HttpOnly, SameSite session cookie and redirects by role", async () => {
    const c = new Client();
    const r = await c.post("/api/auth/login", {
      email: users.superAdmin.toUpperCase(),
      password: PASSWORD,
    });
    expect(r.status).toBe(200);
    expect(r.data.redirectTo).toBe("/dashboard");
    const sc = c.lastSetCookie!;
    expect(sc).toMatch(/^__Host-jumbish_session=/);
    expect(sc).toMatch(/HttpOnly/i);
    expect(sc).toMatch(/Secure/i);
    expect(sc).toMatch(/SameSite=lax/i);
    expect(sc).toMatch(/Path=\//);
    const me = await c.get("/api/auth/me");
    expect(me.status).toBe(200);
    expect(me.data.role).toBe("SUPER_ADMIN");
  });

  it("redirects each role to its own home", async () => {
    const homes: [string, string][] = [
      [users.teamAdmin, "/dashboard"],
      [users.coach, "/training"],
      [users.player, "/me"],
    ];
    for (const [email, home] of homes) {
      const r = await new Client().post("/api/auth/login", { email, password: PASSWORD });
      expect(r.data.redirectTo, email).toBe(home);
    }
  });

  it("stores only a hash of the session token", async () => {
    const c = await loginAs(users.player);
    const token = decodeURIComponent(c.cookie!.split("=")[1]!);
    expect(await db.session.findUnique({ where: { id: token } })).toBeNull();
    expect(
      await db.session.findUnique({
        where: { id: createHash("sha256").update(token).digest("hex") },
      }),
    ).not.toBeNull();
  });

  it("rate-limits repeated failures per account (429 + Retry-After)", async () => {
    const email = users.coach2;
    let last;
    for (let i = 0; i < 6; i++)
      last = await new Client().post("/api/auth/login", { email, password: `bad-password-${i}` });
    expect(last!.status).toBe(429);
    expect(Number(last!.headers.get("retry-after"))).toBeGreaterThan(0);
    // Even the correct password is refused while locked.
    expect((await new Client().post("/api/auth/login", { email, password: PASSWORD })).status).toBe(
      429,
    );
    await db.rateLimit.deleteMany({ where: { key: { contains: email } } });
    expect((await new Client().post("/api/auth/login", { email, password: PASSWORD })).status).toBe(
      200,
    );
  });

  it("rate-limits by IP across accounts", async () => {
    const c = new Client();
    let status = 0;
    for (let i = 0; i < 31; i++)
      status = (
        await c.post("/api/auth/login", { email: `spray-${i}@x.com`, password: "x1234567890" })
      ).status;
    expect(status).toBe(429);
  });
});

describe("sessions", () => {
  it("protects API routes (401 without a session)", async () => {
    const r = await new Client().get("/api/v1/players");
    expect(r.status).toBe(401);
    expect(r.error.code).toBe("UNAUTHENTICATED");
  });

  it("rejects a forged cookie", async () => {
    const c = new Client();
    c.cookie = "__Host-jumbish_session=forged-token-value";
    expect((await c.get("/api/auth/me")).status).toBe(401);
  });

  it("logout invalidates the session server-side and clears the cookie", async () => {
    const c = await loginAs(users.teamAdmin);
    const stolen = c.cookie;
    const r = await c.post("/api/auth/logout");
    expect(r.status).toBe(204);
    expect(c.lastSetCookie).toMatch(/Max-Age=0|Expires=Thu, 01 Jan 1970/i);
    const replay = new Client();
    replay.cookie = stolen;
    expect((await replay.get("/api/auth/me")).status).toBe(401);
  });

  it("expired sessions are rejected and deleted", async () => {
    const c = await loginAs(users.player);
    const token = decodeURIComponent(c.cookie!.split("=")[1]!);
    const id = createHash("sha256").update(token).digest("hex");
    await db.session.update({ where: { id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await c.get("/api/auth/me")).status).toBe(401);
    expect(await db.session.findUnique({ where: { id } })).toBeNull();
  });

  it("extends a session past its half-life (sliding expiry)", async () => {
    const c = await loginAs(users.player);
    const id = createHash("sha256")
      .update(decodeURIComponent(c.cookie!.split("=")[1]!))
      .digest("hex");
    await db.session.update({
      where: { id },
      data: { expiresAt: new Date(Date.now() + 2 * 86400_000) },
    });
    expect((await c.get("/api/auth/me")).status).toBe(200);
    const s = await db.session.findUniqueOrThrow({ where: { id } });
    expect(s.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * 86400_000);
  });

  it("blocks cross-origin state-changing requests (CSRF)", async () => {
    const c = await loginAs(users.superAdmin);
    const r = await c.req(
      "POST",
      "/api/v1/announcements",
      { title: "x", body: "y" },
      { Origin: "https://evil.example" },
    );
    expect(r.status).toBe(403);
  });

  it("deactivating a user ends their sessions and blocks login", async () => {
    const admin = await loginAs(users.superAdmin);
    const email = `temp-${uniq()}@x.com`;
    const created = await admin.post("/api/v1/users", { name: "Temp User", email, role: "PLAYER" });
    expect(created.status).toBe(201);
    const { token } = await tokenFromMail(email);
    const u = new Client();
    expect(
      (
        await u.post("/api/auth/reset-password", {
          token,
          password: "TempPass1234",
          confirmPassword: "TempPass1234",
        })
      ).status,
    ).toBe(200);
    expect((await u.get("/api/auth/me")).status).toBe(200);
    expect(
      (await admin.patch(`/api/v1/users/${created.data.user.id}`, { isActive: false })).status,
    ).toBe(200);
    expect((await u.get("/api/auth/me")).status).toBe(401);
    const relog = await new Client().post("/api/auth/login", { email, password: "TempPass1234" });
    expect(relog.status).toBe(403);
  });
});

describe("invitations (admin-controlled registration)", () => {
  it("admin invite → user sets password → signed in; link is single-use", async () => {
    const admin = await loginAs(users.teamAdmin);
    const email = `invitee-${uniq()}@x.com`;
    const r = await admin.post("/api/v1/users", { name: "New Coach", email, role: "COACH" });
    expect(r.status).toBe(201);
    expect(r.data.inviteEmailed).toBe(true);
    expect(r.data.user.passwordHash).toBeUndefined();
    const { mail, token } = await tokenFromMail(email);
    expect(mail.subject).toMatch(/invited/i);
    expect(mail.text).toContain(`${BASE}/reset-password?token=`);

    // Can't log in before accepting.
    expect(
      (await new Client().post("/api/auth/login", { email, password: "Whatever123" })).status,
    ).toBe(401);

    const weak = await new Client().post("/api/auth/reset-password", {
      token,
      password: "weak",
      confirmPassword: "weak",
    });
    expect(weak.status).toBe(422);

    const u = new Client();
    const accept = await u.post("/api/auth/reset-password", {
      token,
      password: "CoachPass123",
      confirmPassword: "CoachPass123",
    });
    expect(accept.status).toBe(200);
    expect(accept.data.redirectTo).toBe("/training");
    expect((await u.get("/api/auth/me")).data.email).toBe(email);

    const reuse = await new Client().post("/api/auth/reset-password", {
      token,
      password: "AnotherPass123",
      confirmPassword: "AnotherPass123",
    });
    expect(reuse.status).toBe(400);
    expect(
      (await new Client().post("/api/auth/login", { email, password: "CoachPass123" })).status,
    ).toBe(200);
  });

  it("there is no public self-registration endpoint", async () => {
    expect((await new Client().post("/api/auth/register", { email: "x@y.com" })).status).toBe(404);
    expect(
      (
        await new Client().post("/api/v1/users", {
          name: "x",
          email: "x@y.com",
          role: "SUPER_ADMIN",
        })
      ).status,
    ).toBe(401);
  });
});

describe("password reset", () => {
  it("unknown e-mail: same response, no mail sent", async () => {
    const r = await new Client().post("/api/auth/forgot-password", {
      email: `ghost-${uniq()}@x.com`,
    });
    expect(r.status).toBe(200);
    expect(r.data.message).toMatch(/If an account exists/);
    expect(await mails()).toHaveLength(0);
  });

  it("full reset flow signs out other sessions and changes the password", async () => {
    const admin = await loginAs(users.superAdmin);
    const email = `reset-${uniq()}@x.com`;
    await admin.post("/api/v1/users", { name: "Reset Me", email, role: "PLAYER" });
    const invite = await tokenFromMail(email);
    const first = new Client();
    await first.post("/api/auth/reset-password", {
      token: invite.token,
      password: "FirstPass123",
      confirmPassword: "FirstPass123",
    });
    expect((await first.get("/api/auth/me")).status).toBe(200);

    await clearMail();
    expect(
      (await new Client().post("/api/auth/forgot-password", { email: email.toUpperCase() })).status,
    ).toBe(200);
    const { mail, token } = await tokenFromMail(email);
    expect(mail.subject).toMatch(/reset/i);

    const mismatch = await new Client().post("/api/auth/reset-password", {
      token,
      password: "SecondPass123",
      confirmPassword: "Nope12345678",
    });
    expect(mismatch.status).toBe(422);
    expect(mismatch.error.fieldErrors.confirmPassword).toBeTruthy();

    const done = await new Client().post("/api/auth/reset-password", {
      token,
      password: "SecondPass123",
      confirmPassword: "SecondPass123",
    });
    expect(done.status).toBe(200);
    expect((await first.get("/api/auth/me")).status).toBe(401); // old session revoked
    expect(
      (await new Client().post("/api/auth/login", { email, password: "FirstPass123" })).status,
    ).toBe(401);
    expect(
      (await new Client().post("/api/auth/login", { email, password: "SecondPass123" })).status,
    ).toBe(200);
  });

  it("expired reset tokens are refused", async () => {
    const u = await db.user.findUniqueOrThrow({ where: { email: users.player } });
    const raw = `expired-token-${uniq()}-padding-padding`;
    await db.authToken.create({
      data: {
        userId: u.id,
        type: "PASSWORD_RESET",
        tokenHash: createHash("sha256").update(raw).digest("hex"),
        expiresAt: new Date(Date.now() - 1000),
      },
    });
    const r = await new Client().post("/api/auth/reset-password", {
      token: raw,
      password: "NewPass12345",
      confirmPassword: "NewPass12345",
    });
    expect(r.status).toBe(400);
    expect(r.error.message).toMatch(/invalid or has expired/);
  });

  it("forgot-password is rate limited", async () => {
    const email = `rl-${uniq()}@x.com`;
    let status = 0;
    for (let i = 0; i < 4; i++)
      status = (await new Client().post("/api/auth/forgot-password", { email })).status;
    expect(status).toBe(429);
  });
});
