# ADR 0007: Roster management decisions

**Status:** Accepted (Phase 4)

- **Jersey numbers may repeat.** The real roster has two #15s and two #99s, so the per-team unique constraint was replaced by an index. The import preview warns when a number is already used, but doesn't block it.
- **Profile-only coaches.** `Coach.userId` is optional, so a coach can exist without a login (the head coach was added this way). An admin can create a login later with "Create login & invite"; this needs the coach's e-mail address. Deleting a coach also deletes their login, if they have one.
- **Players without logins** are the normal case. A login can be created at add time or later from the player page; this needs the player's e-mail address.
- **Gender** (`MALE`/`FEMALE`/`OTHER`, optional) is stored for mixed-division line ratios. **Joining date** is optional rather than guessed.
- **Bulk import** accepts pasted text: either `Name (M) #7` lines or CSV. The text is parsed in the browser for a live preview. The server re-validates every row, and the import is all-or-nothing (`rows.<n>.<field>` errors).
- **Self-service:**
  - players can edit only their own phone, contact e-mail and emergency contact (`PATCH /api/v1/me/profile`);
  - every user can change their display name, and can change their password if they enter their current one. A password change signs out all other sessions.
- **Seed:** creates only the team and a first Super Admin, and only if none exists. The fictional demo data is created only with `SEED_DEMO=true`, which the integration tests use.
- **Privacy:** coach contact details and login status are shown to admins only. API responses expose a login *state* (`NONE`/`INVITED`/`ACTIVE`/`DEACTIVATED`), never the password hash.
