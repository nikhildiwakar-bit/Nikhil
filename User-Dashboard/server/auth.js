'use strict';
// Authentication: scrypt password hashes, random session tokens stored hashed, login throttling.
const crypto = require('node:crypto');
const { nowIso } = require('./db');

const DEFAULT_PASSWORD = 'Welcome12345'; // the seed's first password; never allowed on a live server
const SESSION_COOKIE = 'ams_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function verifyPassword(password, stored) {
  const [alg, saltB64, hashB64] = String(stored).split('$');
  if (alg !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = crypto.scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(expected, actual);
}

// Used to keep login timing the same when the username does not exist.
const DUMMY_HASH = hashPassword(crypto.randomBytes(12).toString('hex'));

function passwordProblem(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'Password must be at least 8 characters.';
  if (pw.length > 128) return 'Password must be at most 128 characters.';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'Password must contain letters and numbers.';
  return null;
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(sha256(token), userId, new Date(now).toISOString(), new Date(now + SESSION_TTL_MS).toISOString());
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(nowIso());
  return token;
}

function destroySession(db, token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}

function readCookie(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

function sessionUser(db, req) {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token) return null;
  const row = db.prepare(`
    SELECT u.id, u.username, u.role, u.employee_id, u.display_name, u.active, u.must_change_password
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?`).get(sha256(token), nowIso());
  if (!row || !row.active) return null;
  return { ...row, token };
}

function setSessionCookie(res, token, secure) {
  res.setHeader('Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_TTL_MS / 1000}${secure ? '; Secure' : ''}`);
}
function clearSessionCookie(res, secure) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`);
}

// Simple in-memory throttle: 5 failures per username+IP in 15 minutes locks for 15 minutes.
class LoginThrottle {
  constructor(limit = 5, windowMs = 15 * 60 * 1000) { this.limit = limit; this.windowMs = windowMs; this.map = new Map(); }
  key(username, ip) { return `${String(username).toLowerCase()}|${ip}`; }
  blocked(username, ip) {
    const e = this.map.get(this.key(username, ip));
    if (!e) return false;
    if (Date.now() - e.first > this.windowMs) { this.map.delete(this.key(username, ip)); return false; }
    return e.count >= this.limit;
  }
  fail(username, ip) {
    const k = this.key(username, ip);
    const e = this.map.get(k);
    if (!e || Date.now() - e.first > this.windowMs) this.map.set(k, { count: 1, first: Date.now() });
    else e.count += 1;
  }
  clear(username, ip) { this.map.delete(this.key(username, ip)); }
}

module.exports = {
  DEFAULT_PASSWORD,
  hashPassword, verifyPassword, DUMMY_HASH, passwordProblem, createSession, destroySession,
  sessionUser, setSessionCookie, clearSessionCookie, LoginThrottle,
};
