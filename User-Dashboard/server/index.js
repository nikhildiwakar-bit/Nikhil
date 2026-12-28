'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { openDb } = require('./db');
const { createApp } = require('./app');
const { hasUsers, waitingApp } = require('./golive');
const backup = require('./backup');
const { todayLocal } = require('./services/roster');
const { startReminders } = require('./services/reminders');
const { runLockNotices } = require('./services/locks');
const { runSocialReminder } = require('./services/social');
const { runEventReminders, runBudgetNotices } = require('./services/eventplan');

// Railway sets these by itself. Its disk is wiped at every update, so the data must sit on a volume.
const railway = !!process.env.RAILWAY_ENVIRONMENT_ID; const volume = process.env.RAILWAY_VOLUME_MOUNT_PATH;
if (railway && !volume) { console.error('STOPPED: add a volume to this service first (mount path /data). Without it all data would be lost at the next update.'); process.exit(1); }
const production = railway || process.env.NODE_ENV === 'production';
const dbFile = railway ? path.join(volume, 'attendance.db') : process.env.DB_FILE || path.join(__dirname, '..', 'data', 'attendance.db');
const port = Number(process.env.PORT) || 3000;
fs.mkdirSync(path.dirname(dbFile), { recursive: true });

function start() {
  const db = openDb(dbFile); const dir = path.join(path.dirname(dbFile), 'backups');
  const app = createApp({ db, secureCookies: production, trustProxy: railway || process.env.TRUST_PROXY === '1', forcePasswordChange: production, backupDir: production ? dir : null });
  const server = app.listen(port, () => {
    console.log(`Attendance Management System on ${production ? `port ${port}` : `http://localhost:${port}`}  (database: ${dbFile})`);
    startReminders(app.ctx, 20000, [runLockNotices, runSocialReminder, runEventReminders, runBudgetNotices]);
  });
  if (production) {
    const run = () => { try { if (backup.daily(db, dir, todayLocal(app.ctx))) console.log('Backup made.'); } catch (e) { console.error('BACKUP FAILED:', e.message); } };
    run(); setInterval(run, 60 * 60 * 1000).unref();
  }
  process.once('SIGTERM', () => { server.close(); server.closeAllConnections(); db.close(); process.exit(0); });
}

if (production && !hasUsers(dbFile)) {
  const server = waitingApp({ file: dbFile, key: process.env.SETUP_KEY, onReady: () => { server.close(start); server.closeAllConnections(); } })
    .listen(port, () => console.log(`WAITING FOR DATA: run scripts/go-live.js on your own computer.${process.env.SETUP_KEY ? '' : ' SETUP_KEY is not set yet.'}`));
} else start();
