# Ultimate Sports and Education Trust: coaches' attendance

A working attendance platform in two parts:

* **Phone app** (`/m/`, installable to the home screen) for coaches: location-checked check-in and
  check-out, calendar and attendance history.
* **Admin website** (`/`) for admins only: dashboard, coaches, check-in locations
  (geofences), events, social media, attendance and corrections, shifts, reports with Excel/PDF export,
  settings and the audit log. A coach who opens the website is sent to the phone app.
 The backend, database, sign-in, location check and every business rule below are implemented and
covered by automated tests. Design notes: [`docs/DESIGN.md`](docs/DESIGN.md).

## Run it

Needs **Node.js 22.13 or newer** (it uses Node's built-in SQLite, so there is no native build step).

```bash
npm install
npm start                # http://localhost:3000, database in data/attendance.db
```

On first visit you get a one-time **setup** screen: organization name, timezone and the Super Admin's
username and password. Setup is refused once any user exists.

To start with the Ultimate Frisbee team's six people already added:

```bash
DB_FILE=data/demo.db npm run seed:demo
DB_FILE=data/demo.db npm start
```

Open `http://localhost:3000/` for the admin website and `http://localhost:3000/m/` for the phone app.
Sign in as `nikhil.diwakar` (Super Admin) or a player such as `krishna.damor`; everyone's first password is
`Welcome12345`. On your own computer nobody is asked to change it; with `NODE_ENV=production` (live) everyone must
choose their own at first sign-in. The seed creates no attendance or
history. **Placeholders to replace:** each person's email and contact
number (All coaches, Edit): the app requires them, so the seed fills them with obvious dummies.

```bash
npm test                 # 120 tests: go-live, backup, rules, students, pay, month lock, social media, observations, events, coach reports, responsibilities, reminders, geofence, API, permissions, constraints, exports
```

Environment variables: `PORT` (3000), `DB_FILE`, `NODE_ENV=production` (marks the session cookie
`Secure`; serve over HTTPS), `TRUST_PROXY=1` (behind a reverse proxy, so login throttling sees real IPs).

## What is real

| Area | Implemented |
|---|---|
| Sign-in | Username or email + password, scrypt hashes, server-side sessions (12 h, HttpOnly cookie), login throttling (5 failures / 15 min), forced password change for temporary passwords, sign-out everywhere on password change |
| Roles | Super Admin, Admin, Coach. Permission matrix stored in the database and editable by Super Admin; settings and user management can never be granted to other roles; the last active Super Admin cannot be demoted or disabled |
| Employees | Add/edit with validation (unique ID and email), departments, designation, contact, joining date, status, shift, optional login; profile with month summary |
| Locations | Latitude, longitude and an allowed radius (15 m for every location; KG Farm is the first); each employee is assigned one (or may use any active one); a location with employees cannot be deactivated |
| Location check | The phone sends its GPS position and accuracy; the **server** computes the distance (haversine) and refuses check-in and check-out outside the radius or with accuracy worse than the limit (default ±100 m); refused attempts go to the audit log and the dashboard; the position, nearest location and distance are stored on the record. Can be switched off in Settings |
| Phone app | Home (clock, live distance to the ground, the check-in/out button, and what an admin gave the coach until it is opened), Calendar with attendance by day, Me (events, responsibilities, timetable, observations, pay, profile, change password); installable (manifest + service worker; API calls are never cached) |
| Attendance | Check-in/out on the **server clock**; one open session per employee (enforced by a partial unique index as well as code); check-out needs a check-in; late (after grace), early departure, net working time after break, full day / half day / absent from the shift's minimums; night shifts crossing midnight; working days with no record count as absent |
| Corrections | HR/Admin sets times or marks absent with a mandatory reason; before/after written to the audit log in the same transaction; nobody can correct their own record |
| Events | Tournaments and camps with the coaches going. A coach checks in on the travel day and checks out on return; the days between count as event duty (present). Admins can correct the dates with a reason |
| Social media | Posts as idea, planned or posted, with platform, format, date, coach, event and link; overdue posts are flagged; views, likes, comments and shares are **typed in by hand** |
| Dashboard | Each coach's own shift and time at the ground on one line, a two-week register, what is waiting, upcoming events and posts |
| Shifts | Create/edit, start/end, break, grace period, full-day and half-day minimums, bulk assign, organization default shift |
| Reports | Daily, weekly, monthly, employee-wise, department-wise, **location-wise**, late arrivals, working hours; on-screen tables with search/sort/filter; **Excel (.xlsx) and PDF export** built on the server from the same data |
| Settings | Organization name, timezone, working days, default shift (office timings), self check-in on/off, location required on/off, GPS accuracy limit, users, permissions |
| Audit log | Append-only (database triggers refuse update and delete); every create, edit, correction, permission change and export |
| UI | Responsive (sidebar becomes a drawer, tables become cards under 860 px), loading / empty / error states, field-level validation messages, buttons show progress, keyboard-accessible dialogs, dates shown as DD-MMM-YYYY |
| Security | Parameterised SQL only, strict Content-Security-Policy, custom-header CSRF check on every write, output escaping in every template, no secrets in the code |

## What is simulated or not included

* **GPS can be faked.** The server checks the position the phone reports, but a rooted phone or a
  "mock location" app can report a false one. There is no photo, selfie, device binding or Wi-Fi check,
  and anyone with the employee's password can check in for them.
* **Timetable.** Each coach's sessions by weekday, each with its own ground and timing, several a day if needed. The
  whole table can be pasted from a sheet; the server opens the Google Maps links in it to read the positions. Check-in
  opens 60 minutes before a session, only within 15 m of that ground. A session counts as present from 80% of its time and half
  from 40%; a day with a missed session is a half day. A coach without a timetable follows their shift.
* **Level and strengths**: the coach (or an admin) sets a student's level (Beginner, Intermediate, Advanced), how far they can play (School to International), their strengths from a fixed list, and what to work on next.
  Admins filter by all of these on the Students page; the Excel export has them.
* **Calendar** shows events, students' birthdays and social posts for admins, and a coach's own
  attendance, events and students' birthdays on the phone. It reads what is already in the app.
* **Students.** Each coach keeps their own list in the phone app (add, edit, delete), marks P / A per day and sees a
  monthly report. Admins see every coach's students under Students. A coach can never see another coach's students,
  and the Coach role cannot be given any admin permission. A whole list can be pasted from Google Sheets, Excel or
  WhatsApp and is shown for checking before it is saved. Each student has a school, birth date and the parents' mobiles (all optional).
  A deleted student stays in past reports, but the birth date and mobiles are erased. The audit log never holds the mobiles.
* **Google Sheets** export is a copy-and-paste table or an Excel file that Google Sheets opens. The app does not
  connect to a Google account.
* **Photos** of coaches (on their own phone) and students (on the player card, phone or website) are cropped to a 400 px JPEG and stored in the database.
  A student's photo is visible to their own coach and the admins only, and is erased with the student.
* **Reminders** go to phones as web push: 5 minutes before the shift starts and ends, once after the grace
  period if not checked in, and once 10 minutes after the end if not checked out. They are always on, with no
  switch: the phone asks for permission once, at the first tap after sign-in. They need HTTPS on phones, internet on the server, and the server running at that
  time. Set `PUSH_CONTACT=mailto:you@yourdomain` when live (iPhone's service may refuse the placeholder).
  Tested in a browser and against Google's push service, not yet on a real phone.
* **I cannot come today**: on the phone's Home, with a one-line reason. Admins get a notification (without the reason) and see it on the dashboard and under Attendance;
  check-in reminders stop. The day still counts as absent. Checking in after all takes it back.
* **Admin notifications.** Everything an admin is notified about (a coach who cannot come, comments on observations, event, budget and social media reminders) is also saved on the website:
  new ones on the Dashboard until opened, the number on the bell, and the full history with search under the bell. It works even when the browser blocks notifications.
* **Deleting.** Whatever an admin deletes on the website is gone from the coach's phone too. The coach sees it on Home until it is read and gets a notification.
  A Super Admin can also delete an attendance day (with a reason), an event with duty or money in it, any observation, and a coach. A coach with past records is signed out and
  hidden, and the records stay; they can be brought back. Locked months, closed events, posts of past weeks, and grounds or shifts that were used cannot be deleted.
* **Forgotten check-out.** It never stops the next session: the next check-in closes it as "No check-out", with no time and no pay until
  an admin corrects the day. A past day is corrected with both times, and a month with an open check-in cannot be locked.
* **Absent** is counted from the first attendance anyone recorded; on the live app, from the day after the data was sent. Today counts once the session is over.
* **Check-out of a planned session waits** until the coach has marked P or A for every student. With another session still to come that day, or for a coach with more than one ground, marking this session's students is enough (at least one mark since check-in). External duty, extra sessions and coaches without students are not held up. Afterwards the phone asks for one optional line about what was taught, shown under Attendance.
* **Selfie at every check-in and check-out** (regular, external, and at the start and end of event duty). It is taken with the live front camera,
  stored with the attendance and shown to admins under Attendance. The app does not compare faces: an admin looks at the picture. The camera needs HTTPS (or `localhost`).
  Daily automatic copies leave selfies out; the copy downloaded under Settings has them.
* **Phone location needs HTTPS.** Browsers give location only to secure pages (`https://`, or
  `localhost`). Deploy behind HTTPS before employees use it; over plain `http://` the phone app says
  "Location needs a secure (https) connection" and, when location is required, refuses to check in.
* **Location tested with simulated GPS only.** Automated and browser tests set the position in software
  (Playwright geolocation). It has not been tried on a real phone outdoors.
* **Social media numbers are manual.** Nothing connects to Instagram, YouTube or any other platform.
* **Not a native app.** The phone app is a web app (PWA) added to the home screen; there is no Play
  Store / App Store build, no background tracking and no offline check-in.
* **No email or SMS**: no notifications and no "forgot password" email. An administrator resets passwords.
* **No public-holiday calendar**: only weekly working days. A holiday must be handled by a correction.
* **Absences of inactive employees**: absent days are computed only while an employee's current status is
  not Inactive. After someone is made Inactive, their earlier unrecorded days no longer show as absent.
* **Single server process**: SQLite and the in-memory login throttle suit one instance. Several instances
  need PostgreSQL (the SQL is plain and portable) and a shared throttle store.
* **Not load-tested.** Ready for Railway (see “Go live”). Daily copies sit on the same disk as the data, so also download one regularly (Settings, Backup).

## Project layout

```
server/            Express API
  app.js           middleware, security headers, CSRF check, error handling, audit helper
  db.js            schema, constraints, triggers
  auth.js rbac.js  sign-in, sessions, permission matrix
  rules.js time.js attendance calculations and timezone helpers (pure, unit-tested)
  geo.js           distance and geofence check (pure, unit-tested)
  routes/          auth, settings, employees, locations, shifts, attendance, dashboard, reports
  services/        roster (computed absences) and report builder (shared by screen and exports)
public/            admin website, single-page app (no framework, no build step)
  m/               phone app (PWA): index.html, m.js, manifest, service worker, icons
  js/ui.js         reusable components: data table, modal, form fields, stat cards, charts
  js/pages/        one module per screen
tests/             node:test + supertest
scripts/seed-demo.js
```

## External duty

On the phone a coach picks **Regular** (always the default) or **External** above the check-in button. External needs the tournament or place
and accepts any position at any time, for check-in and check-out. The position is saved and admins see it on Attendance (Type: External).
A day with external duty is Present, and regular sessions not attended that day are not counted as missed.

## Pay

Pay is time coached × the coach's hourly rate. A Super Admin sets the rate under **Pay**; a new rate counts from its date, so earlier days keep the old one.

- Regular session: the time between check-in and check-out that falls inside the session. A half day pays the time that was coached.
- External and extra sessions: all of the time from check-in to check-out.
- No check-out: nothing is paid until an admin corrects the day under Attendance. Event trips have no hours, so they pay nothing.

Only Super Admins see everyone's pay (Admins do not, not even in the audit log). A coach sees only their own, under **My pay** on the phone.
Both can copy it for Google Sheets or download Excel. The app only calculates; it does not send money.

## Month lock

A Super Admin locks a month under **Month lock**. From then on no check-in, correction, event duty, student mark or rate change
can touch that month, and its pay stays as it was at that moment. Changing a coach's timetable or joining date later can still change which
empty days the reports show as absent. Locking the running month also closes check-in until the month ends.

Every coach who turned on notifications in the phone app is told, once per lock; a phone that cannot be reached is tried again for three days.
Everyone sees the message on Today for seven days. Unlocking needs a reason and is in the audit log; locking again tells the coaches again.

## Social media, week by week

Every post, story or status is typed in under **Social media** with its date. The app does not read Instagram or any other platform.
A week runs Monday to Sunday and counts as Updated with one entry; the aim is one or two. When the week is over nobody can add, change or
delete what went out in it, views and likes included. Missed weeks stay visible as Missed.

One person gets a notification once a week (Hitesh Surati, Thursday 10:00, until a Super Admin changes it). It is skipped when two updates
are already recorded. That person must press **Turn on notifications** on the Social media page, on each device; phones need HTTPS.

## Session observations

A Super Admin writes what they saw in a coach's session under **Observations**. The coach is notified, reads it under **My observations**
on the phone and can comment; the observer is notified of the comment and can answer. A coach sees only their own observations; Admins who
are not Super Admins see none but their own, not even in the audit log. The writer can edit or delete until the coach has commented.
The page counts observations per month, by observer and by coach, with dates.

## Events

Each event opens on an overview with one **Do this next** and a line for each part. Budget, Coaches, Players, Checklist and Finish have a tab each.

- **Budget used** = money spent, less money that has actually come back. It is compared with the approved budget.
- **Money to take back**: one or many players or coaches (or another name), amount for each, deadline, and ticks for half or full received (or another amount). Every payment can be undone.
- **Coaches** say on the phone if they are going, add travel details and tick their own checklist. They see no money, and only their own students by name.
- **Players** come from the student lists or are typed. From the first day on, **Took part** is ticked for each player, or for everyone going at once. The list can be copied to Google Sheets. The list is marked final, and a signature on paper can be ticked if one is taken; it is optional.
- **Closing** needs the person who follows up and a second Super Admin, on or after the last day, with all money back. Then the event is read-only.
- While an event is open, the person who follows up is notified every 7 days (or 10, or 15). The text holds the total and the next deadline, no names.

Money and closing are for Super Admins only, also in the audit log.

## Coach reports, salary status and responsibilities

**Coach reports** (and the table on the dashboard) show every coach for a month, a year or the last 5 or 12 months: sessions, days came and
absent, children, tournaments hosted and in charge of, observations, pay and averages. Click a coach for the details and a date for that day.
PDF, Excel and Copy for Google Sheets hold the same numbers. Super Admins only.

- Averages use finished months. Days before the first check-in in the app are not counted as absent.
- Children are the students marked P. Per place, they are the ones marked on the days the coach was there.
- **Processed or pending** is a tick a Super Admin sets for each coach and month after the month ends (or is locked). The app sends no money.
- Each event has one or more coaches **in charge**, who hosts it, and whether it took place. The coaches are notified when chosen.
- The budget is due 7 days before an event we host and 30 days before one we travel to. The person who follows up the event is notified
  3 days before that date, and once more after it.
- A new event starts with the checklist items of the last event. The time of each tick is saved as its closing date.
- **Responsibilities** can be given to any coach. The coach is notified, sees only their own, and ticks them on the phone.

## Go live on Railway

1. New project from this GitHub repo. Service settings: branch `new-look-social-kg-farm`, root directory `User-Dashboard`.
2. Add a volume with mount path `/data`. Without one the app refuses to start.
3. `node scripts/go-live.js key` on your own computer; save it on the service as the variable `SETUP_KEY`.
4. Generate a domain, then `node scripts/go-live.js send <link>`. It sends a copy of the data once and prints a new first password for each person.

Until step 4 the live link shows only “being set up”: no sign-in and no set-up page. Remove `SETUP_KEY` afterwards.
On Railway the app turns on secure cookies, forced password change and a daily backup by itself. Keep one replica and leave app sleeping off, or reminders stop.
To restore a backup: empty volume, set `SETUP_KEY`, then `DB_FILE=<backup file> node scripts/go-live.js send <link>`.

## Start by itself on Ubuntu

`bash scripts/autostart.sh` once. The app then starts at every sign-in, restarts if it stops, gets the newest version from
GitHub at each start and always uses `data/demo.db` (set `DB_FILE` for another file). No terminal has to stay open.
Turn it off with `bash scripts/autostart.sh off`. See what it is doing with `journalctl --user -u coach-attendance -n 50`.
