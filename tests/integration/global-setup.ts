import { spawn, execSync, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import http from "node:http";
import { PrismaClient } from "@prisma/client";
import type { TestProject } from "vitest/node";
import { ADMIN_DB_URL, BASE, MAIL_PORT, PORT } from "./config";

let server: ChildProcess | undefined;
let mail: http.Server | undefined;
let dbName: string | undefined;

/** Run a statement on the maintenance database (CREATE/DROP DATABASE can't run inside the target DB). */
async function adminExec(sql: string) {
  const admin = new PrismaClient({ datasources: { db: { url: ADMIN_DB_URL } } });
  try {
    await admin.$executeRawUnsafe(sql);
  } finally {
    await admin.$disconnect();
  }
}

/** Minimal stand-in for Resend's HTTP API that records messages for assertions. */
function startMailCatcher() {
  const messages: unknown[] = [];
  mail = http.createServer((req, res) => {
    if (req.method === "POST" && req.url === "/emails") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        if (req.headers.authorization !== "Bearer test-resend-key") {
          res.writeHead(401).end();
          return;
        }
        messages.push(JSON.parse(body));
        res
          .writeHead(200, { "Content-Type": "application/json" })
          .end(JSON.stringify({ id: String(messages.length) }));
      });
    } else if (req.method === "GET" && req.url === "/messages") {
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(messages));
    } else if (req.method === "DELETE" && req.url === "/messages") {
      messages.length = 0;
      res.writeHead(204).end();
    } else res.writeHead(404).end();
  });
  return new Promise<void>((r) => mail!.listen(MAIL_PORT, r));
}

export async function setup(project: TestProject) {
  if (!existsSync(".next/BUILD_ID"))
    throw new Error("No production build found. Run `npm run build` first.");
  // A brand-new, uniquely named database per run: nothing existing is ever reset.
  dbName = `jumbish_it_${Date.now()}`;
  await adminExec(`CREATE DATABASE "${dbName}"`);
  const url = new URL(ADMIN_DB_URL);
  url.pathname = `/${dbName}`;
  const TEST_DB_URL = url.toString();
  project.provide("testDbUrl", TEST_DB_URL);
  const env = { ...process.env, DATABASE_URL: TEST_DB_URL };
  // Apply every migration to the empty database: this is the migration test.
  execSync("npx prisma migrate deploy", { env, stdio: "pipe" });
  const status = execSync("npx prisma migrate status", { env }).toString();
  if (!/up to date/i.test(status)) throw new Error(`Migrations not applied:\n${status}`);
  execSync("npx tsx prisma/seed.ts", { env: { ...env, SEED_DEMO: "true" }, stdio: "pipe" });

  await startMailCatcher();
  server = spawn("npx", ["next", "start", "-p", String(PORT)], {
    env: {
      ...env,
      RESEND_API_KEY: "test-resend-key",
      MAIL_FROM: "JUMBISH <noreply@test.local>",
      RESEND_API_URL: `http://localhost:${MAIL_PORT}/emails`,
      APP_URL: BASE,
      // Most suites test sign-in and roles; open-access.test.ts starts its own open-mode server.
      AUTH_MODE: "accounts",
      // The suite makes many writes per user; production keeps the default of 120/min.
      WRITE_RATE_LIMIT_PER_MINUTE: "5000",
      CLOUDINARY_CLOUD_NAME: "jumbish-test",
      CLOUDINARY_API_KEY: "test-key",
      CLOUDINARY_API_SECRET: "test-secret",
    },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  server.stderr?.on("data", (d) => process.env.DEBUG_SERVER && process.stderr.write(d));
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("Server did not start");
}

export async function teardown() {
  if (server?.pid) {
    try {
      process.kill(-server.pid, "SIGTERM");
    } catch {}
  }
  await new Promise<void>((r) => (mail ? mail.close(() => r()) : r()));
  // Drop only the database this run created (kept when KEEP_TEST_DB=1 for debugging).
  if (dbName && !process.env.KEEP_TEST_DB) {
    await new Promise((r) => setTimeout(r, 500));
    await adminExec(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
  }
}
