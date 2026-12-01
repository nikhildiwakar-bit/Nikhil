import { spawn, type ChildProcess } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testDbUrl } from "./config";
import { db, uniq } from "./helpers";

// A second server in the default, open-access mode (no AUTH_MODE set).
const PORT = 3201;
const OPEN = `http://localhost:${PORT}`;
let server: ChildProcess;

beforeAll(async () => {
  const env: NodeJS.ProcessEnv = { ...process.env, DATABASE_URL: testDbUrl(), APP_URL: OPEN };
  delete env.AUTH_MODE;
  server = spawn("npx", ["next", "start", "-p", String(PORT)], {
    env,
    stdio: "ignore",
    detached: true,
  });
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${OPEN}/api/health`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("open-access server did not start");
});
afterAll(async () => {
  if (server?.pid) {
    try {
      process.kill(-server.pid, "SIGTERM");
    } catch {}
  }
  await db.$disconnect();
});

const req = (method: string, path: string, body?: unknown, origin = OPEN) =>
  fetch(`${OPEN}${path}`, {
    method,
    redirect: "manual",
    headers: {
      ...(body !== undefined && { "Content-Type": "application/json" }),
      ...(method !== "GET" && { Origin: origin }),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

describe("open-access mode (no sign-in)", () => {
  it("opens the app without a login", async () => {
    const home = await req("GET", "/");
    expect(home.status).toBe(307);
    expect(home.headers.get("location")).toMatch(/\/dashboard$/);
    const dash = await req("GET", "/dashboard");
    expect(dash.status).toBe(200);
    expect(await dash.text()).toContain("Upcoming training");
  });

  it("sends sign-in pages to the dashboard", async () => {
    for (const path of ["/login", "/forgot-password", "/reset-password?token=x"]) {
      const r = await req("GET", path);
      const text = await r.text();
      const target = [307, 308].includes(r.status)
        ? r.headers.get("location")
        : /http-equiv="refresh" content="\d+;url=([^"]+)"/.exec(text)?.[1];
      expect(target, path).toMatch(/\/dashboard$/);
    }
  });

  it("lets anyone read and change data through the API", async () => {
    expect((await req("GET", "/api/v1/players")).status).toBe(200);
    const me = await (await req("GET", "/api/auth/me")).json();
    expect(me.data).toMatchObject({ role: "SUPER_ADMIN", name: "JUMBISH Team" });
    const created = await req("POST", "/api/v1/players", {
      fullName: `Open ${uniq()}`,
      jerseyNumber: 5,
    });
    expect(created.status).toBe(201);
    const id = (await created.json()).data.player.id;
    expect((await req("DELETE", `/api/v1/players/${id}`)).status).toBe(204);
  });

  it("still blocks cross-site requests and validates input", async () => {
    expect(
      (await req("POST", "/api/v1/players", { fullName: "X" }, "https://evil.example")).status,
    ).toBe(403);
    expect((await req("POST", "/api/v1/players", { fullName: "" })).status).toBe(422);
  });

  it("hides account management", async () => {
    const dash = await (await req("GET", "/dashboard")).text();
    expect(dash).not.toContain('href="/users"');
    expect(dash).not.toContain("Account menu");
    const users = await req("GET", "/users");
    const text = await users.text();
    const target = [307, 308].includes(users.status)
      ? users.headers.get("location")
      : /http-equiv="refresh" content="\d+;url=([^"]+)"/.exec(text)?.[1];
    expect(target).toMatch(/\/dashboard$/);
  });
});
