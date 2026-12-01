# ADR 0001: Next.js App Router with Server Actions

**Status:** Accepted (Phase 1); mutation approach superseded by ADR 0006

**Decision:** Use the Next.js App Router. Reads happen in Server Components, mutations use Server Actions, and Route Handlers are reserved for uploads and webhooks.

**Why:** It gives end-to-end TypeScript types and keeps secrets on the server, with less API boilerplate. It also deploys natively on Vercel.

**Consequence:** Every server action must call the auth and policy helpers itself (Phase 3). There is no implicit API gateway.
