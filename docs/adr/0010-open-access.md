# ADR 0010: Open access (no sign-in) by default

**Status:** Accepted (team owner's decision)

**Decision:** The app runs without sign-in by default (`AUTH_MODE` unset or `open`). Every visitor acts as the team's first active Super Admin, which is created automatically if none exists, so all features work and audit logs keep an author. Sign-in pages redirect to the dashboard, and account-only UI is hidden: user menu, Users page, Account page, login-status badges and "create login" buttons.

**Kept intact:** `AUTH_MODE=accounts` restores Phase 3 exactly: e-mail/password sign-in, roles, invites and password reset. The integration suite runs in this mode, plus a dedicated open-mode suite.

**Still enforced in open mode:**
- input validation;
- the cross-site (Origin) check on every change;
- per-visitor write rate limits (keyed by IP);
- security headers and noindex.

**Consequences, accepted by the owner:**
- Anyone with the link can view everything, including players' phone numbers and emergency contacts, and can add, edit or delete any data.
- Keep the URL within the team.
- There is no "who did what": every change is recorded as the team account.
- Player-only features (RSVPs, match availability, "My profile") need to know who the player is, so they don't appear in open mode. Coaches and admins still record attendance and stats for everyone.
