'use strict';
// Role-based access control. Super Admin has every permission (not editable).
// HR/Admin and Employee permissions live in role_permissions and are editable by a Super Admin.

const PERMISSIONS = {
  'dashboard.org': 'View the organization dashboard',
  'employees.view': 'View coaches',
  'employees.manage': 'Add and edit coaches',
  'attendance.self': 'Check in / check out and view own attendance',
  'attendance.view_all': 'View everyone\'s attendance',
  'attendance.correct': 'Correct attendance records (audited)',
  'leave.apply': 'Apply for leave and view own leave',
  'leave.approve': 'Approve or reject leave requests',
  'leave_types.manage': 'Manage leave types',
  'shifts.manage': 'Create shifts and assign them',
  'locations.manage': 'Manage check-in locations',
  'events.manage': 'Manage events and tournament duty',
  'events.money': 'Event budgets, money to take back, and closing events',
  'social.manage': 'Plan and track social media posts',
  'students.own': 'Keep own student list and mark P / A',
  'students.manage': 'View and edit every coach\'s students',
  'pay.own': 'See own pay',
  'pay.manage': 'Set hourly rates and see every coach\'s pay',
  'observations.own': 'Read and comment on observations of own sessions',
  'observations.manage': 'Write observations and see every coach\'s',
  'reports.view': 'View reports',
  'reports.export': 'Export reports to Excel and PDF',
  'audit.view': 'View the audit log',
  'settings.manage': 'Change organization settings and attendance rules',
  'users.manage': 'Manage user accounts, roles and permissions',
};

// Permissions only a Super Admin may ever hold (cannot be granted to other roles).
const SUPER_ONLY = new Set(['settings.manage', 'users.manage', 'pay.manage', 'observations.manage', 'events.money']);

// The only permissions the Coach role may ever hold: a coach account can never reach admin screens or data.
const COACH_ONLY = new Set(['attendance.self', 'leave.apply', 'students.own', 'pay.own', 'observations.own']);

const DEFAULTS = {
  hr_admin: Object.keys(PERMISSIONS).filter((p) => !SUPER_ONLY.has(p)),
  employee: [...COACH_ONLY],
};

const ROLES = { super_admin: 'Super Admin', hr_admin: 'Admin', employee: 'Coach' };

function seedPermissions(db) {
  const count = db.prepare('SELECT COUNT(*) c FROM role_permissions').get().c;
  if (count > 0) return;
  const ins = db.prepare('INSERT INTO role_permissions (role, permission) VALUES (?, ?)');
  for (const [role, perms] of Object.entries(DEFAULTS)) for (const p of perms) ins.run(role, p);
}

function permissionsFor(db, role) {
  if (role === 'super_admin') return Object.keys(PERMISSIONS);
  return db.prepare('SELECT permission FROM role_permissions WHERE role = ?').all(role)
    .map((r) => r.permission).filter((p) => PERMISSIONS[p] && (role !== 'employee' || COACH_ONLY.has(p)));
}

module.exports = { PERMISSIONS, SUPER_ONLY, COACH_ONLY, DEFAULTS, ROLES, seedPermissions, permissionsFor };
