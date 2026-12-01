import { NextResponse, type NextRequest } from "next/server";

const PUBLIC_PATHS = ["/login", "/forgot-password", "/reset-password"];
const COOKIE_NAMES = ["__Host-jumbish_session", "jumbish_session"];

/**
 * Fast edge check: no session cookie means redirect to /login before rendering.
 * This is only a UX optimisation; the real session validation (database
 * lookup, expiry, active user) happens in the (app) layout and every API route.
 */
export function middleware(req: NextRequest) {
  // Open-access mode (the default) has no sign-in, so nothing to redirect.
  if (process.env.AUTH_MODE !== "accounts") return NextResponse.next();
  const { pathname, search } = req.nextUrl;
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`)))
    return NextResponse.next();
  const hasSession = COOKIE_NAMES.some((n) => req.cookies.has(n));
  if (!hasSession) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  // Pages only: API routes return 401 JSON themselves; skip static assets.
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|robots.txt|brand/).*)"],
};
