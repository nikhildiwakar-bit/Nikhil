# JUMBISH: Ultimate Frisbee Team Platform

Team operations platform for JUMBISH: players, coaches, training and attendance, matches and stats, tournaments, announcements, notifications and media.

## Status

| Phase | Scope | State |
|---|---|---|
| 1 | Frontend foundation | ✅ Done |
| 2 | PostgreSQL + Prisma, services, REST API, real data in the UI | ✅ Done and tested |
| 3 | Authentication, sessions, invites, password reset, RBAC | ✅ Done and tested |
| 4 | Player & coach management: import, logins for existing people, filters, self-service profile/account | ✅ Done and tested |
| 5 | Training & attendance: RSVPs, weekly series, attendance report, player attendance history | ✅ Done and tested |
| 6 | Matches: live scoring, availability, tournament schedule by day | ✅ Done and tested |
| 7 | Analytics charts: results, top contributors, attendance trend | ✅ Done and tested |
| 8 | E-mail notification copies + preferences, Cloudinary photo/video uploads, player photos | ✅ Done and tested |
| 9 | Security headers (CSP, HSTS), write rate limit, deployment (Vercel, Docker, GitHub Actions) | ✅ Done; going live needs hosting accounts, see `docs/DEPLOYMENT.md` |

## Performance statistics
Coaches track matches live from the sideline (**Match → Track live stats**): the line on each point (O/D), goals, assists, blocks, hucks, skies, catches, drops and turnovers, with undo. **Statistics** shows every player in one table per tournament or match, and **Export CSV** opens in Google Sheets. See `docs/adr/0011-performance-statistics.md`.

## Access
By default there is **no sign-in**: anyone who opens the app has full access (add, edit, delete), as the team owner chose. To bring back e-mail/password sign-in with roles, set `AUTH_MODE=accounts`. See `docs/adr/0010-open-access.md`.

## Getting started

```bash
cp .env.example .env          # set DATABASE_URL (PostgreSQL 14+)
npm install                   # also runs prisma generate
npm run db:migrate            # apply migrations
npm run db:seed               # team + first Super Admin (set SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD)
npm run dev                   # http://localhost:3000
```

The seed creates no demo data. To get fictional demo players, matches and other records for local experiments, run `SEED_DEMO=true npm run db:seed` on an **empty** database. The integration tests do this automatically on their own throwaway database. Add the real roster from **Players → Import**.

Without `RESEND_API_KEY`, development prints invite and reset e-mails, including their links, to the server console.

### Quick local preview with Docker
```bash
docker compose up --build    # http://localhost:3000, admin from docker-compose.yml
```

## Deploying
See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) (Vercel + Neon, GitHub Actions, or Docker).

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm run lint` / `typecheck` | Static checks |
| `npm test` | Unit tests (no database needed) |
| `npm run test:integration` | API, auth, RBAC and browser tests against a real build and a throwaway PostgreSQL database. Run `npm run build` first. |
| `npm run db:migrate` / `db:deploy` / `db:seed` / `db:studio` | Prisma |
| `npm run db:roster` | Add the JUMBISH roster from `prisma/roster.json` (safe to re-run; also part of `db:seed`) |
| `npm run db:remove-demo` | Remove the fictional demo records (matches only exact demo names; the real roster is never touched) |

## Architecture

```
src/
  app/(auth)/            login, forgot-password, reset-password (also used for invites)
  app/(app)/             authenticated pages (layout validates the session)
  app/api/auth/*         login, logout, me, forgot-password, reset-password
  app/api/v1/*           REST resources (thin wrappers around services)
  middleware.ts          cookie-presence redirect for pages (UX only)
  server/
    auth/                passwords (Argon2id), sessions, permissions matrix, rate limiting
    services/            business logic: validation + authorization + Prisma
    api.ts               route wrapper: auth, CSRF origin check, JSON, error envelope
  lib/validation/        Zod schemas shared by server and forms
  components/forms/      ResourceForm (config-driven), ActionButton
prisma/                  schema, migrations (incl. CHECK constraints), seed
tests/unit, tests/integration
docs/adr/                architecture decisions (0001–0006)
```

See `docs/adr/` for the reasoning behind each decision.

## Branding

The colours and wordmark are **placeholders** until the team confirms official assets. A Super Admin can set the brand colours and a logo URL under **Settings**, and they apply immediately.
