'use strict';
// Web push transport. The server's key pair is made once and kept in the database, so phones stay
// subscribed across restarts and no key ever sits in the code.
const webpush = require('web-push');

// Only real browser push services: the server must never be talked into calling any other address.
const HOSTS = [/^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];
function validEndpoint(url) {
  try { const u = new URL(url); return u.protocol === 'https:' && !u.port && HOSTS.some((h) => h.test(u.hostname)); } catch { return false; }
}

function createPush(db) {
  let keys = db.prepare('SELECT public_key, private_key FROM push_keys WHERE id = 1').get();
  if (!keys) {
    const k = webpush.generateVAPIDKeys();
    db.prepare('INSERT OR IGNORE INTO push_keys (id, public_key, private_key) VALUES (1, ?, ?)').run(k.publicKey, k.privateKey);
    keys = db.prepare('SELECT public_key, private_key FROM push_keys WHERE id = 1').get();
  }
  const vapidDetails = { subject: process.env.PUSH_CONTACT || 'mailto:admin@example.org', publicKey: keys.public_key, privateKey: keys.private_key };
  return {
    publicKey: keys.public_key,
    send: (subscription, payload, ttl) => webpush.sendNotification(subscription, payload, { vapidDetails, TTL: ttl, urgency: 'high', timeout: 10000 }),
  };
}
module.exports = { createPush, validEndpoint };
