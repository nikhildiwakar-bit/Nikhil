# ADR 0008: Training RSVPs, weekly series and attendance reporting

**Status:** Accepted (Phase 5)

- **RSVP** (`GOING` / `MAYBE` / `NOT_GOING`, with an optional note) is stored separately from **attendance**. An RSVP is the player's intent; attendance is what the coach records.
  - Only a user linked to a player profile can RSVP, and only for themselves.
  - RSVP closes when the session starts or if it is cancelled.
  - Everyone sees the totals. Coaches and admins see who answered what, and each player's RSVP is shown beside their name in the attendance form.
- **Weekly series:** "Repeat weekly for N weeks" (1–26) creates N independent sessions that share a `seriesId`. Each session can be edited or cancelled on its own. "Delete this & later" removes the remaining sessions of the series. Only one notification is sent per series.
- **Attendance report:**
  - attendance rate = (present + late) ÷ sessions where the player was marked;
  - cancelled and future sessions are excluded;
  - the default range is the last 90 days;
  - scope follows the usual rules: admins see everyone, coaches see their assigned players, players see only themselves (shown on **My profile**).
