import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { AppError, toAppError } from "./errors";
import type { Actor } from "./auth/actor";
import { requireApiActor } from "./auth/current-user";
import { rateLimit } from "./auth/rate-limit";

type Params = Record<string, string>;
type Ctx<P extends Params> = { params: Promise<P> };

export type ApiContext<P extends Params> = {
  req: NextRequest;
  params: P;
  query: Record<string, string>;
  body: () => Promise<unknown>;
  client: { ip: string; userAgent: string | null };
};

const MAX_BODY_BYTES = 1_000_000;
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const WRITE_LIMIT = Number(process.env.WRITE_RATE_LIMIT_PER_MINUTE) || 120;

export function clientInfo(req: NextRequest) {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "unknown";
  return { ip, userAgent: req.headers.get("user-agent") };
}

/**
 * CSRF defence in depth: session cookies are SameSite=Lax, and state-changing
 * requests must also come from our own origin.
 */
function assertSameOrigin(req: NextRequest) {
  if (SAFE_METHODS.has(req.method)) return;
  const origin = req.headers.get("origin");
  if (!origin) return; // non-browser clients (no ambient cookies to abuse)
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!host || new URL(origin).host !== host)
    throw new AppError("FORBIDDEN", "Cross-origin request blocked");
}

export function errorResponse(err: unknown) {
  const e = toAppError(err);
  const res = NextResponse.json(
    { error: { code: e.code, message: e.message, fieldErrors: e.fieldErrors } },
    { status: e.status },
  );
  if (e.retryAfterSeconds) res.headers.set("Retry-After", String(e.retryAfterSeconds));
  return res;
}

function buildContext<P extends Params>(req: NextRequest, params: P): ApiContext<P> {
  return {
    req,
    params,
    query: Object.fromEntries(req.nextUrl.searchParams.entries()),
    client: clientInfo(req),
    body: async () => {
      const len = Number(req.headers.get("content-length") ?? 0);
      if (len > MAX_BODY_BYTES) throw new AppError("BAD_REQUEST", "Request body too large");
      const text = await req.text();
      if (text.length > MAX_BODY_BYTES) throw new AppError("BAD_REQUEST", "Request body too large");
      if (!text) return {};
      try {
        return JSON.parse(text);
      } catch {
        throw new AppError("BAD_REQUEST", "Invalid JSON body");
      }
    },
  };
}

function wrap(result: unknown, status: number) {
  if (result instanceof Response) return result;
  if (result === undefined) return new NextResponse(null, { status: 204 });
  return NextResponse.json({ data: result }, { status, headers: { "Cache-Control": "no-store" } });
}

/** Authenticated route: `fn` receives the signed-in actor. */
export function route<P extends Params = Params>(
  fn: (actor: Actor, ctx: ApiContext<P>) => Promise<unknown>,
  opts: { status?: number } = {},
) {
  return async (req: NextRequest, ctx: Ctx<P>) => {
    try {
      assertSameOrigin(req);
      const actor = await requireApiActor();
      // Abuse guard: state-changing requests per user per minute (default 120).
      if (!SAFE_METHODS.has(req.method))
        await rateLimit(`write:${actor.id}:${clientInfo(req).ip}`, WRITE_LIMIT, 60);
      return wrap(await fn(actor, buildContext(req, await ctx.params)), opts.status ?? 200);
    } catch (err) {
      return errorResponse(err);
    }
  };
}

/** Public route (login, password reset). */
export function publicRoute<P extends Params = Params>(
  fn: (ctx: ApiContext<P>) => Promise<unknown>,
  opts: { status?: number } = {},
) {
  return async (req: NextRequest, ctx: Ctx<P>) => {
    try {
      assertSameOrigin(req);
      return wrap(await fn(buildContext(req, await ctx.params)), opts.status ?? 200);
    } catch (err) {
      return errorResponse(err);
    }
  };
}
