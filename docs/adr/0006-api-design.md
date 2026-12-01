# ADR 0006: API design

**Status:** Accepted (Phase 2)

- **REST route handlers** under `/api/v1/*` (resources) and `/api/auth/*` (authentication), plus `/api/health`. This replaces the "Server Actions for mutations" idea from ADR 0001: one HTTP API serves both the web UI and future clients such as a mobile app, and it can be tested end-to-end.
- **Layers:** route (`src/app/api/**/route.ts`, 2–5 lines each) → `route()` wrapper (auth, CSRF origin check, JSON parsing, error mapping) → service (`src/server/services/*`: validation, permissions, Prisma).
- **Server Components** call the same services directly for reads, so the same permission checks apply.
- **Response envelope:**
  - success: `{ data }`;
  - error: `{ error: { code, message, fieldErrors? } }` with status codes 401, 403, 404, 409, 422 (validation), 429 (with `Retry-After`) and 500. Unknown errors are logged server-side and never leaked to the client.
- **Pagination:** list endpoints accept `?page` and `?pageSize` (maximum 100) and return `{ items, total, page, pageSize }`.
- **Notifications** are created by services as side effects: a new training or match, a cancelled training, a completed match, or a new announcement notifies every active team member except the author.
