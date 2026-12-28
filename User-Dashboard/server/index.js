'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { openDb } = require('./db');
const { createApp } = require('./app');
const { startReminders } = require('./services/reminders');
const { runLockNotices } = require('./services/locks');
const { runSocialReminder } = require('./services/social');
const { runEventReminders, runBudgetNotices } = require('./services/eventplan');

const dbFile = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'attendance.db');
fs.mkdirSync(path.dirname(dbFile), { recursive: true });
const db = openDb(dbFile);
const production = process.env.NODE_ENV === 'production';
const app = createApp({ db, secureCookies: production, trustProxy: process.env.TRUST_PROXY === '1', forcePasswordChange: production });
const port = Number(process.env.PORT) || 3000;
app.listen(port, () => {
  console.log(`Attendance Management System on http://localhost:${port}  (database: ${dbFile})`);
  startReminders(app.ctx, 20000, [runLockNotices, runSocialReminder, runEventReminders, runBudgetNotices]);
});
