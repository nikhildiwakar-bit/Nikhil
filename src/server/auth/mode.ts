/**
 * Access mode, read at runtime.
 * - "open" (default): no sign-in. Every visitor acts as the team's Super Admin.
 *   Chosen by the team owner so the whole team can use the app without accounts.
 * - "accounts": e-mail/password sign-in with roles (Phase 3), kept intact.
 */
export function isOpenAccess() {
  return process.env.AUTH_MODE !== "accounts";
}
