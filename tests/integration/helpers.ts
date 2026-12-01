import { PrismaClient } from "@prisma/client";
import { BASE, MAIL, PASSWORD, testDbUrl } from "./config";

export const db = new PrismaClient({ datasources: { db: { url: testDbUrl() } } });

let ipCounter = 1;

/** Cookie-carrying HTTP client that behaves like a browser on our origin. */
export class Client {
  cookie: string | null = null;
  ip = `10.0.${Math.floor(ipCounter / 250)}.${ipCounter++ % 250}`;
  lastSetCookie: string | null = null;

  async req(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await fetch(`${BASE}${path}`, {
      method,
      redirect: "manual",
      headers: {
        ...(body !== undefined && { "Content-Type": "application/json" }),
        ...(method !== "GET" && { Origin: BASE }),
        ...(this.cookie && { Cookie: this.cookie }),
        "X-Forwarded-For": this.ip,
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const setCookie = res.headers.get("set-cookie");
    if (setCookie) {
      this.lastSetCookie = setCookie;
      const [pair] = setCookie.split(";");
      this.cookie = pair!.endsWith("=") ? null : pair!;
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {}
    return {
      status: res.status,
      json,
      data: json?.data,
      error: json?.error,
      headers: res.headers,
      text,
    };
  }
  get = (p: string) => this.req("GET", p);
  post = (p: string, b?: unknown) => this.req("POST", p, b ?? {});
  patch = (p: string, b: unknown) => this.req("PATCH", p, b);
  put = (p: string, b: unknown) => this.req("PUT", p, b);
  del = (p: string) => this.req("DELETE", p);
}

export async function loginAs(email: string, password = PASSWORD) {
  const c = new Client();
  const r = await c.post("/api/auth/login", { email, password });
  if (r.status !== 200) throw new Error(`login ${email} failed: ${r.status} ${r.text}`);
  return c;
}

export const users = {
  superAdmin: "admin@jumbish.local",
  teamAdmin: "teamadmin@jumbish.local",
  coach: "coach@jumbish.local",
  coach2: "coach2@jumbish.local",
  player: "player@jumbish.local",
};

type Mail = { to: string; subject: string; text: string; from: string };
export async function mails(): Promise<Mail[]> {
  return (await fetch(`${MAIL}/messages`)).json();
}
export async function clearMail() {
  await fetch(`${MAIL}/messages`, { method: "DELETE" });
}
export async function tokenFromMail(to: string) {
  // Other e-mails (e.g. notification copies) may arrive too: take the newest one with a link.
  const m = (await mails())
    .filter((x) => x.to === to && /reset-password\?token=/.test(x.text))
    .at(-1);
  if (!m) throw new Error(`no invite/reset mail to ${to}`);
  const link = /https?:\/\/\S+reset-password\?token=([\w-]+)/.exec(m.text);
  return { mail: m, token: link![1]! };
}

export const uniq = () => Math.random().toString(36).slice(2, 8);
