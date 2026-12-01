import type { Role } from "@prisma/client";

/** Where each role lands after signing in. */
export function homePathForRole(role: Role): string {
  switch (role) {
    case "SUPER_ADMIN":
    case "TEAM_ADMIN":
      return "/dashboard";
    case "COACH":
      return "/training";
    case "PLAYER":
      return "/me";
  }
}

/** Only allow same-site relative redirects (prevents open redirects). */
export function safeNextPath(next: string | null | undefined): string | null {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\"))
    return null;
  return next;
}
