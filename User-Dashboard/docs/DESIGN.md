# Attendance Management System — Design

## 1. Architecture

```
Phone app /m/ (PWA, employees)      Admin website / (SPA, Super Admin + HR/Admin)
   │  JSON over HTTPS, session cookie (HttpOnly, SameSite=Lax)
   ▼
Express app (server/app.js)
   ├─ auth.js        sessions, password hashing (scrypt), login throttle
   ├─ rbac.js        permission matrix (role → permission), stored in DB
   ├─ rules.js       pure attendance calculations (late, early, duration, status)
   ├─ geo.js         distance (haversine) and geofence check, pure
   ├─ time.js        timezone helpers (all storage in UTC, display in org timezone)
   ├─ routes/*.js    one router per module
   └─ export.js      Excel (exceljs) and PDF (pdfkit) generation
   ▼
SQLite (node:sqlite) — schema + constraints in server/db.js
```

* **Server is the source of truth.** Check-in/out time is the server clock, never the browser's.
  The phone sends only its GPS position and accuracy; the server decides inside or outside.
* **Location check:** allowed locations are the employee's assigned location, or every active location
  if none is assigned. Refused when accuracy > `max_accuracy_m` or distance > radius, on check-in AND
  check-out; each refusal is audited (`check_in_refused` / `check_out_refused`). `require_location`
  in settings switches it off (the position is still stored when the phone sends one).
* **Web is admin-only:** a signed-in user without any admin permission is redirected to `/m/`.
* **Every rule that matters is enforced twice:** in code, and by a database constraint where
  SQLite can express it (unique active session, one record per employee per day, CHECKs).
* SQLite keeps the project dependency-free to run. The data layer uses plain SQL, so moving to
  PostgreSQL means porting `db.js` and the few `ON CONFLICT` statements.

## 2. Database schema

| Table | Purpose | Key constraints |
|---|---|---|
| `organization` | single row: name, timezone, working days, default shift, attendance rules, `require_location`, `max_accuracy_m` | `id = 1` CHECK |
| `locations` | office name, address, latitude, longitude, allowed radius, active | name unique (case-insensitive); lat/lng range, radius 20–5000 CHECK |
| `departments` | department list | `name` unique (case-insensitive) |
| `shifts` | name, start, end, break, grace, full-day and half-day minutes | times `HH:MM` CHECK |
| `employees` | employee code, name, department, designation, email, phone, joining date, status, shift, location | `code` unique, `email` unique |
| `users` | login account (**username** + password), role, linked employee | `username` unique (lowercase a-z 0-9 . _ -, 3–32), role CHECK |
| `sessions` | hashed session tokens with expiry | token hash primary key |
| `role_permissions` | permission matrix for `hr_admin` and `employee` | (role, permission) PK |
| `attendance` | one row per employee per work date, with check-in/out position, accuracy, matched location and distance | UNIQUE(employee_id, work_date); **partial unique index: one open check-in per employee** ; check_out > check_in CHECK |
| `leave_types` | name, annual quota, paid flag | name unique |
| `leave_requests` | employee, type, from, to, days, reason, status, decided by | to ≥ from CHECK, status CHECK |
| `audit_log` | who, what, entity, before/after JSON, reason, time (UTC); includes refused check-ins | append-only (triggers refuse update/delete) |

All timestamps are stored as UTC ISO-8601 strings. `work_date` is the date in the organization's
timezone on which the shift started (so night shifts that cross midnight stay on one date).
Schema changes after the first version are numbered migrations (`PRAGMA user_version`) in `db.js`.

## 3. Roles and permissions

| Permission | Super Admin | HR/Admin (default) | Employee (default) |
|---|---|---|---|
| dashboard.org (organization dashboard) | ✔ | ✔ | — |
| employees.view / employees.manage | ✔ | ✔ / ✔ | — |
| attendance.self (own check-in/out, own records) | ✔ | ✔ | ✔ |
| attendance.view_all | ✔ | ✔ | — |
| attendance.correct (manual correction, audited) | ✔ | ✔ | — |
| leave.apply (own) | ✔ | ✔ | ✔ |
| leave.approve | ✔ | ✔ | — |
| leave_types.manage | ✔ | ✔ | — |
| shifts.manage | ✔ | ✔ | — |
| locations.manage (office locations, geofences) | ✔ | ✔ | — |
| reports.view / reports.export | ✔ | ✔ | — |
| settings.manage (organization, working days, rules) | ✔ | — | — |
| users.manage (accounts, roles, permission matrix) | ✔ | — | — |
| audit.view | ✔ | ✔ | — |

Super Admin always has every permission (not editable). The HR/Admin and Employee columns are stored in
`role_permissions` and are editable by a Super Admin under Settings → Roles & permissions.

## 4. Attendance rules

For an employee on a work date with shift S (start, end, break, grace, full_day_minutes, half_day_minutes):

* **Duration** = check_out − check_in − break (break deducted only if the span is longer than the break).
* **Late** if check_in > shift start + grace. Late minutes are counted from the shift start.
* **Early departure** if check_out < shift end. Early minutes = shift end − check_out.
* **Status after check-out:** worked ≥ full_day_minutes → `present`; ≥ half_day_minutes → `half_day`;
  otherwise `absent` (insufficient hours).
* **While checked in:** status `present` (open session).
* **No record on a working day:** shown as `absent` in dashboards and reports (computed, not stored).
  Non-working days (from Settings) and days before joining are not counted.
* **Approved leave:** each working day in the range gets a stored `on_leave` record linked to the
  request. Approval is refused if any of those days already has a check-in. Cancelling an approved
  leave removes those records.
* **One open check-in:** enforced by a partial unique index; a second check-in on the same day is refused.
* **Check-out needs an open check-in** on the employee's record.
* **Corrections** (HR/Admin): set check-in/out or status with a mandatory reason; before and after are
  written to `audit_log` in the same transaction.

## 5. Pages

| Route | Who | Content |
|---|---|---|
| `#/login`, `#/setup` | public | sign in with username and password; first-run setup (only while no user exists) |
| `#/dashboard` | dashboard.org | summary line, counts that open their lists, one timeline per coach, two-week register, items waiting, events, planned posts, recent activity |
| `#/employees`, `#/employees/:id` | employees.view | table (search, filters, sort), add/edit form, profile with history |
| `#/attendance` | attendance.view_all | daily register with filters; correction dialog |
| `#/events` | events.manage | tournaments and camps, coaches going, event duty dates |
| `#/social` | social.manage | post plan and results; numbers are typed in, no platform is connected |
| `#/locations` | locations.manage | office locations: coordinates, radius, map link, employee count, add/edit |
| `/m/` Today, History, Leave, Me | attendance.self, leave.apply | **phone app**: live distance to office, check-in/out, month history, leave balance and requests, profile |
| `#/leave/requests` | leave.approve | pending and decided requests, approve/reject |
| `#/reports` | reports.view | daily/weekly/monthly/employee/department/location/late/hours; Excel + PDF export |
| `#/shifts` | shifts.manage | shift list, create/edit, assign |
| `#/settings` | settings.manage / users.manage | organization, working days, leave types, users, permission matrix |
| `#/audit` | audit.view | audit log |
| `#/profile` | all | own profile, change password |

## 6. Simulated / not included (stated honestly)

* GPS can be faked by a rooted phone or a mock-location app; no selfie, device binding or Wi-Fi check.
* Browsers give location only over HTTPS (or localhost): deploy behind HTTPS.
* Location has been tested only with simulated positions (unit tests, API tests, Playwright geolocation).
* The phone app is a PWA, not a store app; no background tracking, no offline check-in.
* No email/SMS notifications; no password-reset email (admins reset passwords).
* No public holiday calendar; only weekly working days.
* `npm run seed:demo` creates the six real coaches only; emails and phone numbers are dummies to replace.
* Not deployed anywhere; runs locally with `npm start`.
