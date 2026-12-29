'use strict';
// Copies of the whole database. The live server makes one a day and keeps the newest seven beside the data.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const NAME = /^attendance-\d{4}-\d{2}-\d{2}\.db$/;
const KEEP = 7;

function copyTo(db, file) { fs.rmSync(file, { force: true }); db.prepare('VACUUM INTO ?').run(file); }

const list = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => NAME.test(f)).sort().reverse() : []);

// Makes today's copy if there is none yet. Returns true when it made one.
function daily(db, dir, today) {
  const file = path.join(dir, `attendance-${today}.db`);
  if (fs.existsSync(file)) return false;
  fs.mkdirSync(dir, { recursive: true });
  copyTo(db, `${file}.part`);
  // Seven copies of every selfie would fill a small disk, so daily copies leave them out. The copy an admin downloads has them.
  const copy = new DatabaseSync(`${file}.part`); copy.exec('DELETE FROM selfies; VACUUM'); copy.close(); fs.renameSync(`${file}.part`, file);
  for (const old of list(dir).slice(KEEP)) fs.rmSync(path.join(dir, old));
  return true;
}

module.exports = { copyTo, daily, list };
