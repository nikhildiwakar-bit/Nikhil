# ADR 0004: Data model and constraints

**Status:** Accepted (Phase 2)

- **PostgreSQL + Prisma**, with migrations in `prisma/migrations`. These are applied with `prisma migrate deploy` in CI and production.
- **Single team now, multi-team ready.** Every domain row has a `teamId`, and every service query is scoped to the signed-in user's team.
- **Integrity lives in the database, not only in Zod:**
  - unique jersey per team, unique attendance per (session, player), unique stat line per (match, player), unique tournament entrant name;
  - a case-insensitive unique index on `User.email`;
  - CHECK constraints for jersey 0–99, non-negative scores and stats, spirit 0–20, `endsAt > startsAt`, and `endDate >= startDate`;
  - explicit `onDelete` rules: deleting a training removes its attendance; deleting a tournament keeps its matches but unlinks them; deleting a user keeps their announcements with the author set to null.
- **Timestamps** (`createdAt`/`updatedAt`) on every mutable table. An `AuditLog` table records who changed what.
- The spec's "Role" model is a **Postgres enum** rather than a table. There are four fixed roles, and their permissions live in code (ADR 0005), so they can't drift through data edits.
- Date-only fields (`joinedAt`, tournament dates) use `@db.Date`. Datetimes are stored in UTC and displayed in the team time zone (Settings).
