# ADR 0011: Performance statistics and the live stat tracker

**Status:** Accepted

## Tracked per player, per match
- points played, split into O points (the team started on offence) and D points (started on defence);
- goals, assists, blocks, hucks, skies, catches, drops and turnovers;
- a derived plus/minus = goals + assists + blocks − turnovers − drops.

The database enforces that points played = O + D.

## Live tracker (`/matches/:id/track`)
- The coach picks the 7 on the field, sets O or D, and taps **We scored** or **They scored**. This credits every player on the line and updates the score. O/D then flips automatically, because the team that scores pulls next.
- Player actions are one tap each.
- Every action is an atomic increment and is logged as a `StatEvent`, so **Undo** reverses exactly the last action and simultaneous taps are never lost (both are tested).
- Success shows in the "Recent" list rather than as pop-ups, so nothing covers the buttons during play.

## Statistics page (`/stats`)
- All players in one table for all matches, one tournament or one match.
- Sortable columns and top-performer cards.
- Scoping follows the usual rules: coaches see their assigned players, and players see themselves (in sign-in mode).

## Export to Google Sheets
- **Export CSV** downloads `/api/v1/performance/export?matchId=…` (or `?tournamentId=…`). The file opens directly in Google Sheets (File → Import) or Excel. Cells that start with `= + - @` are prefixed with `'`, so a name can never run as a spreadsheet formula.
- **Live link:** when the app is deployed in open-access mode, `=IMPORTDATA("<app url>/api/v1/performance/export?matchId=…")` in a Google Sheet keeps it in sync.
- A direct "push to my Google Drive" button would need a Google Cloud project with OAuth consent. That is deferred until the team has a Google Workspace or Cloud account to own it.
