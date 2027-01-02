'use strict';
// Database layer: schema, constraints and a small transaction helper.
// All timestamps are UTC ISO-8601 strings. work_date / dates are 'YYYY-MM-DD' in the org timezone.
process.removeAllListeners('warning'); // silence node:sqlite ExperimentalWarning only
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS organization (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  working_days TEXT NOT NULL DEFAULT '1,2,3,4,5',      -- ISO weekdays, 1 = Monday
  default_shift_id INTEGER REFERENCES shifts(id) ON DELETE SET NULL,
  allow_self_checkin INTEGER NOT NULL DEFAULT 1 CHECK (allow_self_checkin IN (0,1)),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS departments (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS departments_name_ci ON departments(lower(name));

CREATE TABLE IF NOT EXISTS shifts (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 60),
  start_time TEXT NOT NULL CHECK (start_time GLOB '[0-2][0-9]:[0-5][0-9]'),
  end_time TEXT NOT NULL CHECK (end_time GLOB '[0-2][0-9]:[0-5][0-9]'),
  break_minutes INTEGER NOT NULL DEFAULT 0 CHECK (break_minutes BETWEEN 0 AND 240),
  grace_minutes INTEGER NOT NULL DEFAULT 0 CHECK (grace_minutes BETWEEN 0 AND 120),
  full_day_minutes INTEGER NOT NULL CHECK (full_day_minutes BETWEEN 1 AND 1440),
  half_day_minutes INTEGER NOT NULL CHECK (half_day_minutes BETWEEN 1 AND 1440),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_at TEXT NOT NULL,
  CHECK (half_day_minutes <= full_day_minutes)
);
CREATE UNIQUE INDEX IF NOT EXISTS shifts_name_ci ON shifts(lower(name));

CREATE TABLE IF NOT EXISTS employees (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL CHECK (length(trim(code)) BETWEEN 1 AND 20),
  full_name TEXT NOT NULL CHECK (length(trim(full_name)) BETWEEN 1 AND 100),
  department_id INTEGER REFERENCES departments(id) ON DELETE RESTRICT,
  designation TEXT NOT NULL DEFAULT '' CHECK (length(designation) <= 80),
  email TEXT NOT NULL CHECK (length(email) <= 254),
  phone TEXT NOT NULL DEFAULT '' CHECK (length(phone) <= 20),
  joining_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','on_notice','inactive')),
  shift_id INTEGER REFERENCES shifts(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS employees_code_ci ON employees(lower(code));
CREATE UNIQUE INDEX IF NOT EXISTS employees_email_ci ON employees(lower(email));

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL CHECK (length(username) BETWEEN 3 AND 32
    AND username NOT GLOB '*[^a-z0-9._-]*'),            -- lowercase letters, digits, . _ -
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('super_admin','hr_admin','employee')),
  employee_id INTEGER UNIQUE REFERENCES employees(id) ON DELETE SET NULL,
  display_name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0,1)),
  created_at TEXT NOT NULL,
  last_login_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS users_username ON users(username);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role TEXT NOT NULL CHECK (role IN ('hr_admin','employee')),
  permission TEXT NOT NULL,
  PRIMARY KEY (role, permission)
);

CREATE TABLE IF NOT EXISTS attendance (
  id INTEGER PRIMARY KEY,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  work_date TEXT NOT NULL,
  shift_id INTEGER REFERENCES shifts(id) ON DELETE SET NULL,
  check_in_at TEXT,
  check_out_at TEXT,
  status TEXT NOT NULL CHECK (status IN ('present','half_day','absent','on_leave')),
  late_minutes INTEGER NOT NULL DEFAULT 0 CHECK (late_minutes >= 0),
  early_minutes INTEGER NOT NULL DEFAULT 0 CHECK (early_minutes >= 0),
  worked_minutes INTEGER NOT NULL DEFAULT 0 CHECK (worked_minutes >= 0),
  leave_request_id INTEGER REFERENCES leave_requests(id) ON DELETE SET NULL,
  source TEXT NOT NULL CHECK (source IN ('self','admin','correction','leave')),
  corrected INTEGER NOT NULL DEFAULT 0 CHECK (corrected IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (employee_id, work_date),
  CHECK (check_out_at IS NULL OR check_in_at IS NOT NULL),
  CHECK (check_out_at IS NULL OR check_out_at > check_in_at)
);
-- Business rule: an employee cannot have more than one active (open) check-in session.
CREATE UNIQUE INDEX IF NOT EXISTS attendance_one_open_session
  ON attendance(employee_id) WHERE check_in_at IS NOT NULL AND check_out_at IS NULL;
CREATE INDEX IF NOT EXISTS attendance_date ON attendance(work_date);

CREATE TABLE IF NOT EXISTS leave_types (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 60),
  annual_quota INTEGER NOT NULL CHECK (annual_quota BETWEEN 0 AND 365),
  paid INTEGER NOT NULL DEFAULT 1 CHECK (paid IN (0,1)),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1))
);
CREATE UNIQUE INDEX IF NOT EXISTS leave_types_name_ci ON leave_types(lower(name));

CREATE TABLE IF NOT EXISTS leave_requests (
  id INTEGER PRIMARY KEY,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  leave_type_id INTEGER NOT NULL REFERENCES leave_types(id) ON DELETE RESTRICT,
  from_date TEXT NOT NULL,
  to_date TEXT NOT NULL,
  days INTEGER NOT NULL CHECK (days >= 1),
  reason TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 500),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  decided_at TEXT,
  decision_note TEXT CHECK (decision_note IS NULL OR length(decision_note) <= 500),
  created_at TEXT NOT NULL,
  CHECK (to_date >= from_date)
);
CREATE INDEX IF NOT EXISTS leave_requests_emp ON leave_requests(employee_id, status);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  user_name TEXT NOT NULL,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id INTEGER,
  before_json TEXT,
  after_json TEXT,
  reason TEXT
);
CREATE INDEX IF NOT EXISTS audit_at ON audit_log(at);
-- The audit log is append-only.
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_log
  BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_log
  BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
`;

// Numbered migrations, applied once each in order (tracked in PRAGMA user_version).
const MIGRATIONS = [
  // 1: office locations, geofenced check-in, GPS evidence on every attendance row.
  `CREATE TABLE IF NOT EXISTS locations (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
     address TEXT NOT NULL DEFAULT '' CHECK (length(address) <= 200),
     latitude REAL NOT NULL CHECK (latitude BETWEEN -90 AND 90),
     longitude REAL NOT NULL CHECK (longitude BETWEEN -180 AND 180),
     radius_m INTEGER NOT NULL CHECK (radius_m BETWEEN 20 AND 5000),
     active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
     created_at TEXT NOT NULL
   );
   CREATE UNIQUE INDEX IF NOT EXISTS locations_name_ci ON locations(lower(name));
   ALTER TABLE employees ADD COLUMN location_id INTEGER REFERENCES locations(id) ON DELETE RESTRICT;
   ALTER TABLE organization ADD COLUMN require_location INTEGER NOT NULL DEFAULT 1 CHECK (require_location IN (0,1));
   ALTER TABLE organization ADD COLUMN max_accuracy_m INTEGER NOT NULL DEFAULT 100 CHECK (max_accuracy_m BETWEEN 10 AND 1000);
   ALTER TABLE attendance ADD COLUMN check_in_location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL;
   ALTER TABLE attendance ADD COLUMN check_in_lat REAL;
   ALTER TABLE attendance ADD COLUMN check_in_lng REAL;
   ALTER TABLE attendance ADD COLUMN check_in_accuracy_m INTEGER;
   ALTER TABLE attendance ADD COLUMN check_in_distance_m INTEGER;
   ALTER TABLE attendance ADD COLUMN check_out_location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL;
   ALTER TABLE attendance ADD COLUMN check_out_lat REAL;
   ALTER TABLE attendance ADD COLUMN check_out_lng REAL;
   ALTER TABLE attendance ADD COLUMN check_out_accuracy_m INTEGER;
   ALTER TABLE attendance ADD COLUMN check_out_distance_m INTEGER;
   CREATE INDEX IF NOT EXISTS employees_location ON employees(location_id);`,
  // 2: HR/Admin gets the new locations permission on databases that already had a permission matrix.
  `INSERT OR IGNORE INTO role_permissions (role, permission)
     SELECT 'hr_admin', 'locations.manage' WHERE EXISTS (SELECT 1 FROM role_permissions);`,
  // 3: sign in with an email as well as a username; events (tournaments, camps) and event duty (travel) trips.
  `ALTER TABLE users ADD COLUMN email TEXT;
   CREATE UNIQUE INDEX IF NOT EXISTS users_email_ci ON users(lower(email)) WHERE email IS NOT NULL;
   CREATE TABLE IF NOT EXISTS events (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
     kind TEXT NOT NULL CHECK (kind IN ('tournament','camp','other')),
     venue TEXT NOT NULL DEFAULT '' CHECK (length(venue) <= 120),
     start_date TEXT NOT NULL,
     end_date TEXT NOT NULL,
     notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 500),
     created_at TEXT NOT NULL,
     CHECK (end_date >= start_date)
   );
   CREATE TABLE IF NOT EXISTS event_members (
     event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
     employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
     PRIMARY KEY (event_id, employee_id)
   );
   CREATE TABLE IF NOT EXISTS event_trips (
     id INTEGER PRIMARY KEY,
     event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
     employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
     start_date TEXT NOT NULL,
     start_at TEXT NOT NULL,
     end_date TEXT,
     end_at TEXT,
     source TEXT NOT NULL DEFAULT 'self' CHECK (source IN ('self','admin')),
     created_at TEXT NOT NULL,
     CHECK (end_date IS NULL OR end_date >= start_date),
     CHECK ((end_date IS NULL) = (end_at IS NULL))
   );
   CREATE UNIQUE INDEX IF NOT EXISTS event_trips_one_open ON event_trips(employee_id) WHERE end_at IS NULL;
   CREATE UNIQUE INDEX IF NOT EXISTS event_trips_one_per_event ON event_trips(event_id, employee_id);
   CREATE INDEX IF NOT EXISTS event_trips_emp ON event_trips(employee_id, start_date);
   INSERT OR IGNORE INTO role_permissions (role, permission)
     SELECT 'hr_admin', 'events.manage' WHERE EXISTS (SELECT 1 FROM role_permissions);`,
  // 4: social media tracker
  `CREATE TABLE IF NOT EXISTS social_posts (
     id INTEGER PRIMARY KEY,
     title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 2 AND 120),
     platform TEXT NOT NULL CHECK (platform IN ('instagram','youtube','facebook','whatsapp','x','linkedin','other')),
     format TEXT NOT NULL CHECK (format IN ('photo','reel','video','story','live','text')),
     status TEXT NOT NULL CHECK (status IN ('idea','planned','posted')),
     post_date TEXT,
     link TEXT NOT NULL DEFAULT '' CHECK (length(link) <= 500),
     employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
     event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
     notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
     views INTEGER CHECK (views >= 0),
     likes INTEGER CHECK (likes >= 0),
     comments INTEGER CHECK (comments >= 0),
     shares INTEGER CHECK (shares >= 0),
     numbers_at TEXT,
     created_at TEXT NOT NULL,
     CHECK (status = 'idea' OR post_date IS NOT NULL),
     CHECK (status = 'posted' OR (views IS NULL AND likes IS NULL AND comments IS NULL AND shares IS NULL))
   );
   CREATE INDEX IF NOT EXISTS social_posts_date ON social_posts(status, post_date);
   INSERT OR IGNORE INTO role_permissions (role, permission)
     SELECT 'hr_admin', 'social.manage' WHERE EXISTS (SELECT 1 FROM role_permissions);`,
  // 5: KG Farm is the first real ground, and every ground uses a 50 m radius. The seeded placeholder
  // "Practice Ground" (untouched coordinates only) becomes KG Farm, so coaches assigned to it move along.
  // A brand-new database has no organization yet and is left empty.
  `UPDATE locations SET name = 'KG Farm', address = '', latitude = 21.241944, longitude = 72.750667
     WHERE name = 'Practice Ground' AND latitude = 21.1702 AND longitude = 72.8311
       AND NOT EXISTS (SELECT 1 FROM locations WHERE lower(name) = 'kg farm');
   INSERT INTO locations (name, address, latitude, longitude, radius_m, active, created_at)
     SELECT 'KG Farm', '', 21.241944, 72.750667, 50, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE EXISTS (SELECT 1 FROM organization) AND NOT EXISTS (SELECT 1 FROM locations WHERE lower(name) = 'kg farm');
   UPDATE locations SET radius_m = 50;`,
  // 6: phone reminders (web push)
  `CREATE TABLE IF NOT EXISTS push_keys (id INTEGER PRIMARY KEY CHECK (id = 1), public_key TEXT NOT NULL, private_key TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS push_subscriptions (
     id INTEGER PRIMARY KEY,
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     endpoint TEXT NOT NULL UNIQUE,
     p256dh TEXT NOT NULL,
     auth TEXT NOT NULL,
     created_at TEXT NOT NULL
   );
   CREATE INDEX IF NOT EXISTS push_subscriptions_user ON push_subscriptions(user_id);
   CREATE TABLE IF NOT EXISTS reminders_sent (
     employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
     work_date TEXT NOT NULL,
     kind TEXT NOT NULL CHECK (kind IN ('in_soon','in_forgot','out_soon','out_forgot')),
     sent_at TEXT NOT NULL,
     PRIMARY KEY (employee_id, work_date, kind)
   );`,
  // 7: students of each coach with a daily P/A register, and coach photos
  `CREATE TABLE IF NOT EXISTS students (
     id INTEGER PRIMARY KEY,
     employee_id INTEGER NOT NULL REFERENCES employees(id),
     full_name TEXT NOT NULL CHECK (length(trim(full_name)) BETWEEN 2 AND 80),
     name_key TEXT NOT NULL,
     gender TEXT NOT NULL CHECK (gender IN ('male','female')),
     created_at TEXT NOT NULL,
     removed_at TEXT
   );
   CREATE UNIQUE INDEX IF NOT EXISTS students_one_name ON students(employee_id, name_key) WHERE removed_at IS NULL;
   CREATE TABLE IF NOT EXISTS student_marks (
     student_id INTEGER NOT NULL REFERENCES students(id),
     mark_date TEXT NOT NULL,
     status TEXT NOT NULL CHECK (status IN ('P','A')),
     employee_id INTEGER NOT NULL REFERENCES employees(id),
     marked_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
     marked_at TEXT NOT NULL,
     PRIMARY KEY (student_id, mark_date)
   );
   CREATE INDEX IF NOT EXISTS student_marks_date ON student_marks(mark_date, employee_id);
   CREATE TABLE IF NOT EXISTS employee_photos (
     employee_id INTEGER PRIMARY KEY REFERENCES employees(id) ON DELETE CASCADE,
     data BLOB NOT NULL CHECK (length(data) <= 307200),
     updated_at TEXT NOT NULL
   );
   INSERT OR IGNORE INTO role_permissions (role, permission)
     SELECT v.role, v.permission FROM (SELECT 'employee' AS role, 'students.own' AS permission UNION ALL SELECT 'hr_admin', 'students.own' UNION ALL SELECT 'hr_admin', 'students.manage') v
     WHERE EXISTS (SELECT 1 FROM role_permissions);`,
  // 8: student details. All optional, so a list typed quickly by name can be completed later.
  `ALTER TABLE students ADD COLUMN school TEXT CHECK (length(school) <= 120);
   ALTER TABLE students ADD COLUMN birth_date TEXT;
   ALTER TABLE students ADD COLUMN father_phone TEXT CHECK (length(father_phone) = 10);
   ALTER TABLE students ADD COLUMN mother_phone TEXT CHECK (length(mother_phone) = 10);`,
  // 9: weekly timetable per coach, and several visits in one day. The attendance row stays one per day:
  // first check-in, last check-out and the totals of its visits. Reminders are counted per session.
  `CREATE TABLE IF NOT EXISTS timetable (
     id INTEGER PRIMARY KEY,
     employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
     location_id INTEGER NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
     weekday INTEGER NOT NULL CHECK (weekday BETWEEN 1 AND 7),
     start_time TEXT NOT NULL CHECK (start_time GLOB '[0-2][0-9]:[0-5][0-9]'),
     end_time TEXT NOT NULL CHECK (end_time GLOB '[0-2][0-9]:[0-5][0-9]'),
     valid_from TEXT NOT NULL,
     valid_to TEXT,
     created_at TEXT NOT NULL,
     CHECK (end_time > start_time)
   );
   CREATE INDEX IF NOT EXISTS timetable_emp ON timetable(employee_id, weekday);
   CREATE TABLE IF NOT EXISTS attendance_visits (
     id INTEGER PRIMARY KEY,
     attendance_id INTEGER NOT NULL REFERENCES attendance(id) ON DELETE CASCADE,
     location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
     start_time TEXT, end_time TEXT,
     check_in_at TEXT NOT NULL, check_out_at TEXT,
     status TEXT NOT NULL CHECK (status IN ('present','half_day','absent')),
     late_minutes INTEGER NOT NULL DEFAULT 0, early_minutes INTEGER NOT NULL DEFAULT 0, worked_minutes INTEGER NOT NULL DEFAULT 0,
     check_in_lat REAL, check_in_lng REAL, check_in_accuracy_m INTEGER, check_in_distance_m INTEGER,
     check_out_lat REAL, check_out_lng REAL, check_out_accuracy_m INTEGER, check_out_distance_m INTEGER,
     CHECK (check_out_at IS NULL OR check_out_at > check_in_at)
   );
   CREATE INDEX IF NOT EXISTS attendance_visits_day ON attendance_visits(attendance_id);
   CREATE UNIQUE INDEX IF NOT EXISTS attendance_visits_one_open ON attendance_visits(attendance_id) WHERE check_out_at IS NULL;
   CREATE TABLE reminders_new (
     employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
     work_date TEXT NOT NULL,
     kind TEXT NOT NULL CHECK (kind IN ('in_soon','in_forgot','out_soon','out_forgot')),
     slot TEXT NOT NULL DEFAULT '',
     sent_at TEXT NOT NULL,
     PRIMARY KEY (employee_id, work_date, kind, slot)
   );
   INSERT OR IGNORE INTO reminders_new (employee_id, work_date, kind, sent_at) SELECT employee_id, work_date, kind, sent_at FROM reminders_sent;
   DROP TABLE reminders_sent;
   ALTER TABLE reminders_new RENAME TO reminders_sent;`,
  // 10: check-in and check-out only within 10 m, at every ground. The old column did not allow less than 20 m.
  `ALTER TABLE locations ADD COLUMN radius_new INTEGER NOT NULL DEFAULT 10 CHECK (radius_new BETWEEN 5 AND 5000);
   ALTER TABLE locations DROP COLUMN radius_m;
   ALTER TABLE locations RENAME COLUMN radius_new TO radius_m;`,
  // 11: 15 m at every ground. The app does not accept more (see routes/locations.js).
  `UPDATE locations SET radius_m = 15;`,
  // 12: external duty: a check-in away from the coach's own grounds, with the tournament or place typed in.
  `ALTER TABLE attendance_visits ADD COLUMN external TEXT CHECK (external IS NULL OR length(external) BETWEEN 3 AND 80);`,
  // 13: hourly rates. Each counts from its date until the next one, in paise.
  `CREATE TABLE IF NOT EXISTS pay_rates (
     employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
     valid_from TEXT NOT NULL,
     rate_paise INTEGER NOT NULL CHECK (rate_paise BETWEEN 100 AND 10000000),
     set_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
     set_at TEXT NOT NULL,
     PRIMARY KEY (employee_id, valid_from)
   );
   INSERT OR IGNORE INTO role_permissions (role, permission)
     SELECT v.role, 'pay.own' FROM (SELECT 'employee' AS role UNION ALL SELECT 'hr_admin') v WHERE EXISTS (SELECT 1 FROM role_permissions);`,
  // 14: locked months, with the pay as it was when locked, and which coaches were told.
  `CREATE TABLE IF NOT EXISTS month_locks (
     month TEXT PRIMARY KEY CHECK (month GLOB '20[0-9][0-9]-[01][0-9]'),
     locked_at TEXT NOT NULL,
     locked_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
     pay_json TEXT NOT NULL
   );
   CREATE TABLE IF NOT EXISTS month_lock_notices (
     month TEXT NOT NULL,
     locked_at TEXT NOT NULL,
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     sent_at TEXT NOT NULL,
     PRIMARY KEY (month, locked_at, user_id)
   );`,
  // 15: who is reminded once a week to post on social media, when, and which weeks they were reminded.
  `CREATE TABLE IF NOT EXISTS social_plan (
     id INTEGER PRIMARY KEY CHECK (id = 1),
     user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
     weekday INTEGER NOT NULL DEFAULT 4 CHECK (weekday BETWEEN 1 AND 7),
     time TEXT NOT NULL DEFAULT '10:00' CHECK (time GLOB '[0-2][0-9]:[0-5][0-9]'),
     created_at TEXT NOT NULL
   );
   INSERT OR IGNORE INTO social_plan (id, user_id, created_at) VALUES (1, (SELECT id FROM users WHERE username = 'hitesh.surati'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
   CREATE TABLE IF NOT EXISTS social_reminders (
     week TEXT PRIMARY KEY,
     user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
     sent_at TEXT NOT NULL
   );`,
  // 16: session observations written by a Super Admin about one coach, with comments from both sides.
  `CREATE TABLE IF NOT EXISTS observations (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
     observer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
     obs_date TEXT NOT NULL,
     place TEXT NOT NULL CHECK (length(place) BETWEEN 2 AND 80),
     topic TEXT NOT NULL DEFAULT '' CHECK (length(topic) <= 120),
     went_well TEXT NOT NULL CHECK (length(went_well) <= 2000),
     to_improve TEXT NOT NULL DEFAULT '' CHECK (length(to_improve) <= 2000),
     seen_at TEXT,
     observer_seen_at TEXT,
     created_at TEXT NOT NULL
   );
   CREATE INDEX IF NOT EXISTS observations_coach ON observations(employee_id, obs_date);
   CREATE TABLE IF NOT EXISTS observation_comments (
     id INTEGER PRIMARY KEY,
     observation_id INTEGER NOT NULL REFERENCES observations(id) ON DELETE CASCADE,
     user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
     body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 1000),
     at TEXT NOT NULL
   );
   CREATE INDEX IF NOT EXISTS observation_comments_of ON observation_comments(observation_id);
   INSERT OR IGNORE INTO role_permissions (role, permission)
     SELECT v.role, 'observations.own' FROM (SELECT 'employee' AS role UNION ALL SELECT 'hr_admin') v WHERE EXISTS (SELECT 1 FROM role_permissions);`,
  // 17: the whole plan of an event: budget, expenses, money to take back, players, checklists, and closing by two people.
  `CREATE TABLE IF NOT EXISTS event_plans (
     event_id INTEGER PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
     manager_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
     remind_days INTEGER NOT NULL DEFAULT 7 CHECK (remind_days IN (7,10,15)),
     reminded_on TEXT NOT NULL,
     planned_paise INTEGER CHECK (planned_paise > 0),
     approved_paise INTEGER CHECK (approved_paise > 0),
     approved_by TEXT, approved_on TEXT,
     sheet_url TEXT NOT NULL DEFAULT '' CHECK (length(sheet_url) <= 500),
     players_final_at TEXT,
     close1_at TEXT, close1_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
     close2_at TEXT, close2_by INTEGER REFERENCES users(id) ON DELETE SET NULL
   );
   CREATE TABLE IF NOT EXISTS event_expenses (
     id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
     title TEXT NOT NULL CHECK (length(title) BETWEEN 2 AND 80), category TEXT NOT NULL CHECK (category IN ('travel','stay','food','entry','kit','other')),
     amount_paise INTEGER NOT NULL CHECK (amount_paise > 0), spent_on TEXT NOT NULL, created_at TEXT NOT NULL
   );
   CREATE INDEX IF NOT EXISTS event_expenses_of ON event_expenses(event_id);
   CREATE TABLE IF NOT EXISTS event_returns (
     id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
     person_kind TEXT NOT NULL CHECK (person_kind IN ('coach','player','other')), person_name TEXT NOT NULL,
     amount_paise INTEGER NOT NULL CHECK (amount_paise > 0), due_date TEXT NOT NULL,
     note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 200), created_at TEXT NOT NULL
   );
   CREATE INDEX IF NOT EXISTS event_returns_of ON event_returns(event_id);
   CREATE TABLE IF NOT EXISTS event_return_payments (
     id INTEGER PRIMARY KEY, return_id INTEGER NOT NULL REFERENCES event_returns(id) ON DELETE CASCADE,
     amount_paise INTEGER NOT NULL CHECK (amount_paise > 0), paid_on TEXT NOT NULL,
     noted_by INTEGER REFERENCES users(id) ON DELETE SET NULL, noted_at TEXT NOT NULL
   );
   CREATE INDEX IF NOT EXISTS event_return_payments_of ON event_return_payments(return_id);
   CREATE TABLE IF NOT EXISTS event_players (
     id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
     student_id INTEGER REFERENCES students(id) ON DELETE SET NULL, full_name TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'maybe' CHECK (status IN ('maybe','going','not_going')), signed_on TEXT,
     UNIQUE (event_id, student_id)
   );
   CREATE TABLE IF NOT EXISTS event_checklist (
     id INTEGER PRIMARY KEY AUTOINCREMENT, event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
     side TEXT NOT NULL CHECK (side IN ('admin','coach')), title TEXT NOT NULL CHECK (length(title) BETWEEN 2 AND 120),
     done_at TEXT, done_by INTEGER REFERENCES users(id) ON DELETE SET NULL, UNIQUE (event_id, side, title)
   );
   CREATE TABLE IF NOT EXISTS event_ticks (
     item_id INTEGER NOT NULL REFERENCES event_checklist(id) ON DELETE CASCADE,
     employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE, at TEXT NOT NULL, PRIMARY KEY (item_id, employee_id)
   );
   CREATE TABLE IF NOT EXISTS event_replies (
     event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE, employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
     going INTEGER NOT NULL CHECK (going IN (0,1)), note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 300), at TEXT NOT NULL, PRIMARY KEY (event_id, employee_id)
   );
   INSERT OR IGNORE INTO event_plans (event_id, manager_id, reminded_on) SELECT id, (SELECT user_id FROM social_plan WHERE id = 1), date('now') FROM events;`,
  // 18: who hosts an event, its main coach and whether it took place; responsibilities; salaries marked as processed.
  `CREATE TABLE IF NOT EXISTS event_info (
     event_id INTEGER PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
     hosted INTEGER NOT NULL DEFAULT 0 CHECK (hosted IN (0,1)),
     lead_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
     outcome TEXT CHECK (outcome IN ('held','cancelled'))
   );
   INSERT OR IGNORE INTO event_info (event_id) SELECT id FROM events;
   INSERT OR IGNORE INTO event_checklist (event_id, side, title) SELECT p.event_id, 'admin', t.title FROM event_plans p, (SELECT 'Transport informed' AS title UNION ALL SELECT 'Food vendor informed') t WHERE p.close1_at IS NULL OR p.close2_at IS NULL;
   CREATE TABLE IF NOT EXISTS event_notices (
     event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE, kind TEXT NOT NULL, sent_at TEXT NOT NULL, PRIMARY KEY (event_id, kind)
   );
   CREATE TABLE IF NOT EXISTS duties (
     id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
     event_id INTEGER REFERENCES events(id) ON DELETE CASCADE, title TEXT NOT NULL CHECK (length(title) BETWEEN 2 AND 120),
     note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 500), due_date TEXT,
     created_by INTEGER REFERENCES users(id) ON DELETE SET NULL, created_at TEXT NOT NULL, done_at TEXT
   );
   CREATE INDEX IF NOT EXISTS duties_of ON duties(employee_id);
   CREATE TABLE IF NOT EXISTS pay_processed (
     employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE, month TEXT NOT NULL, amount_paise INTEGER NOT NULL,
     processed_by INTEGER REFERENCES users(id) ON DELETE SET NULL, processed_at TEXT NOT NULL, PRIMARY KEY (employee_id, month)
   );`,
  // 19: which players took part, and which player a return belongs to.
  `CREATE TABLE IF NOT EXISTS event_played (player_id INTEGER PRIMARY KEY REFERENCES event_players(id) ON DELETE CASCADE, marked_at TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS event_return_player (return_id INTEGER PRIMARY KEY REFERENCES event_returns(id) ON DELETE CASCADE, player_id INTEGER NOT NULL REFERENCES event_players(id) ON DELETE CASCADE);
   CREATE INDEX IF NOT EXISTS event_return_player_of ON event_return_player(player_id);`,
  // 20: an event can have several main coaches in charge. event_info.lead_id is no longer used.
  `CREATE TABLE IF NOT EXISTS event_leads (event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE, employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE, PRIMARY KEY (event_id, employee_id));
   INSERT OR IGNORE INTO event_leads (event_id, employee_id) SELECT event_id, lead_id FROM event_info WHERE lead_id IS NOT NULL;`,
  // 21: the selfie taken at every check-in and check-out.
  `CREATE TABLE IF NOT EXISTS selfies (
     id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE, work_date TEXT NOT NULL,
     kind TEXT NOT NULL CHECK (kind IN ('check_in','check_out','event_start','event_end')), at TEXT NOT NULL, data BLOB NOT NULL
   );
   CREATE INDEX IF NOT EXISTS selfies_day ON selfies(work_date, employee_id);`,
  // 22: what each coach has already opened, so Home stops showing it.
  `CREATE TABLE IF NOT EXISTS coach_reads (
     employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE, kind TEXT NOT NULL CHECK (kind IN ('duty','event','lead','lock')),
     ref TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (employee_id, kind, ref)
   );`,
  // 23: how far each student can play and what they are good at.
  `CREATE TABLE IF NOT EXISTS student_skills (
     student_id INTEGER PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,
     level TEXT CHECK (level IN ('beginner','school','city','state','national','international')), strengths TEXT NOT NULL DEFAULT '[]',
     improve TEXT NOT NULL DEFAULT '' CHECK (length(improve) <= 300), updated_at TEXT NOT NULL, updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL
   );`,
  // 24: beginner / intermediate / advanced, for a student and for the players in an observed session.
  // "Beginner" used to be one of the "can play up to" choices, so it moves over.
  (db) => {
    addColumn(db, 'student_skills', 'skill', "TEXT CHECK (skill IN ('beginner','intermediate','advanced'))");
    addColumn(db, 'observations', 'player_level', "TEXT CHECK (player_level IN ('beginner','intermediate','advanced','mixed'))");
    db.exec("UPDATE student_skills SET skill = 'beginner', level = NULL WHERE level = 'beginner'");
  },
  // 25: "I cannot come today" with the reason, and one line about what was taught in a session.
  `CREATE TABLE IF NOT EXISTS day_absences (
     employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE, work_date TEXT NOT NULL,
     reason TEXT NOT NULL CHECK (length(reason) BETWEEN 3 AND 200), created_at TEXT NOT NULL, PRIMARY KEY (employee_id, work_date)
   );
   CREATE TABLE IF NOT EXISTS session_notes (
     employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE, work_date TEXT NOT NULL, out_at TEXT NOT NULL,
     body TEXT NOT NULL CHECK (length(body) BETWEEN 2 AND 200), PRIMARY KEY (employee_id, out_at)
   );`,
  // 26: a session nobody checked out of, and the day from which a missed session counts as absent on the live app.
  (db) => { addColumn(db, 'attendance_visits', 'no_checkout', 'INTEGER NOT NULL DEFAULT 0'); addColumn(db, 'attendance', 'no_checkout', 'INTEGER NOT NULL DEFAULT 0'); addColumn(db, 'organization', 'live_from', 'TEXT'); },
  // 27: what an admin deleted, told to the coach; and coaches who were deleted but have past records.
  (db) => {
    addColumn(db, 'employees', 'removed_at', 'TEXT');
    db.exec(`CREATE TABLE IF NOT EXISTS coach_notices (id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      title TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL, seen_at TEXT);
      CREATE INDEX IF NOT EXISTS coach_notices_coach ON coach_notices(employee_id, id);`);
  },
  // 28: what each admin was notified about, kept as history.
  `CREATE TABLE IF NOT EXISTS admin_notices (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     kind TEXT NOT NULL, once TEXT, title TEXT NOT NULL, body TEXT NOT NULL, url TEXT, created_at TEXT NOT NULL, seen_at TEXT, UNIQUE (user_id, once));
   CREATE INDEX IF NOT EXISTS admin_notices_user ON admin_notices(user_id, created_at);
   CREATE INDEX IF NOT EXISTS admin_notices_kind ON admin_notices(kind);`,
  // 29: a photo on a student's player card.
  `CREATE TABLE IF NOT EXISTS student_photos (student_id INTEGER PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,
     data BLOB NOT NULL CHECK (length(data) <= 307200), updated_at TEXT NOT NULL);`,
];

function addColumn(db, table, name, type) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
}

function openDb(file) {
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  let version = db.prepare('PRAGMA user_version').get().user_version;
  while (version < MIGRATIONS.length) {
    tx(db, () => {
      const step = MIGRATIONS[version];
      if (typeof step === 'function') step(db); else db.exec(step);
      db.exec(`PRAGMA user_version = ${version + 1}`);
    });
    version += 1;
  }
  return db;
}

// Run fn inside a transaction; rolls back on any throw.
function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

const nowIso = () => new Date().toISOString();

module.exports = { openDb, tx, nowIso };
