'use strict';
// Profile photos of coaches and students: small JPEGs kept in the database.
const { HttpError } = require('../validate');

function assertJpeg(b) {
  if (!Buffer.isBuffer(b) || b.length < 100 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) throw new HttpError(400, 'This file is not a photo we can use.');
}
function sendJpeg(res, data) {
  res.setHeader('Content-Type', 'image/jpeg');
  res.setHeader('Cache-Control', 'private, max-age=86400'); // the address changes with every new photo
  res.send(Buffer.from(data));
}

module.exports = { assertJpeg, sendJpeg };
