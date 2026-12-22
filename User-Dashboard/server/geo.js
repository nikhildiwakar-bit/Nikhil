'use strict';
// Geofence rules for check-in/check-out. Pure functions; the server makes the decision, never the phone.

// Great-circle distance in metres (haversine).
function distanceM(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(a))));
}

// Validate the coordinates a phone sent. Returns { lat, lng, accuracy } or an error message.
function readPosition(body) {
  const lat = Number(body && body.latitude);
  const lng = Number(body && body.longitude);
  const acc = Number(body && body.accuracy);
  if (body == null || body.latitude == null || body.longitude == null) return { error: 'Your location is needed to check in. Allow location access and try again.' };
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) return { error: 'The location sent by your phone is not valid.' };
  if (!Number.isFinite(acc) || acc < 0 || acc > 100000) return { error: 'The location accuracy sent by your phone is not valid.' };
  return { lat, lng, accuracy: Math.round(acc) };
}

// Decide whether a position is inside an allowed location.
// allowed: the employee's own location, or every active location when the employee has none.
// Returns { ok, location, distance_m, nearest, message }.
function checkGeofence(pos, allowed, maxAccuracyM) {
  if (!allowed.length) return { ok: false, message: 'No location is set up for you. Ask your admin to assign one.' };
  if (pos.accuracy > maxAccuracyM) {
    return { ok: false, message: `Your location is too imprecise (±${pos.accuracy} m; up to ±${maxAccuracyM} m is accepted). Turn on precise location / GPS, move near a window and try again.` };
  }
  const ranked = allowed.map((l) => ({ location: l, distance_m: distanceM(pos.lat, pos.lng, l.latitude, l.longitude) }))
    .sort((a, b) => (a.distance_m - a.location.radius_m) - (b.distance_m - b.location.radius_m));
  const best = ranked[0];
  if (best.distance_m <= best.location.radius_m) return { ok: true, location: best.location, distance_m: best.distance_m };
  return {
    ok: false, nearest: best.location, distance_m: best.distance_m,
    message: `You are ${formatDistance(best.distance_m)} from ${best.location.name}. You must be within ${best.location.radius_m} m to check in or out.`,
  };
}

const formatDistance = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);

module.exports = { distanceM, readPosition, checkGeofence, formatDistance };
