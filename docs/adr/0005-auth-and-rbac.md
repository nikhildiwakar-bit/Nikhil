# ADR 0005: Authentication, sessions and RBAC

**Status:** Accepted (Phase 3)

## Authentication
- **Server-side database sessions, not JWTs.** This follows the session pattern popularised by Lucia: a 256-bit random token in the cookie, with only its SHA-256 stored in `Session`. It gives instant revocation on logout, password reset, role change or deactivation. Auth.js was considered, but its credentials provider only supports JWT sessions, which can't be revoked.
- **Passwords** are hashed with Argon2id (`@node-rs/argon2`) using OWASP parameters (19 MiB, t=2). The policy is 10–128 characters with at least one letter and one number. Plain text is never stored or logged.
- **Cookie:** `__Host-jumbish_session` (in production), `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, 30-day expiry. The session slides forward once less than 15 days remain.
- **Registration is admin-controlled.** Admins create accounts and the user receives a single-use, 7-day invite link to set a password. There is no public sign-up.
- **Password reset** uses a single-use, hashed, 1-hour token. The response is the same whether or not the account exists. A successful reset signs out every other session.
- **Rate limiting** is stored in Postgres (fixed window, one atomic upsert), so it works on serverless without Redis:
  - login: 5 attempts per account and 30 per IP per 15 minutes;
  - forgot-password: 3 per account and 10 per IP per hour;
  - reset-password: 20 per IP per hour.
- **Login timing:** a dummy hash is checked when the account doesn't exist, so timing doesn't reveal which e-mails are registered.

## Authorization
- `src/server/auth/permissions.ts` is the **single permission matrix**. Services call `assertCan()`, so every API route and server-rendered page enforces the same rules. The UI uses `can()` only to hide controls.
- **Row-level scoping:** admins see the whole roster, coaches see only assigned players (`Coach.players`), and players see only themselves. This applies to players, stats and attendance.
- Only a Super Admin can manage Team Admins or Super Admins. The last active Super Admin can't be demoted or removed, and nobody can change their own role.
- Records from other teams return **404**, never 403, so their existence isn't revealed.

## Request protection
- `middleware.ts` redirects page requests without a session cookie to `/login?next=…`. This is for UX only; the real checks happen in the `(app)` layout and in every API route.
- Mutating API calls must come from our own `Origin` (CSRF defence in depth on top of `SameSite=Lax`). Request bodies are capped at 1 MB and all input is validated with Zod.
- Open-redirect protection is applied to `?next=`.
- The client IP for rate limits comes from `X-Forwarded-For`, which Vercel sets. Behind another proxy, make sure that proxy overwrites the header.
