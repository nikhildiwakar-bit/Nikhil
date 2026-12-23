'use strict';
// Reads the position out of a Google Maps link. Only Google Maps addresses are ever opened.
const HOST = /^(maps\.app\.goo\.gl|goo\.gl|(www\.|maps\.)?google\.(com|co\.in))$/;
const okUrl = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && !x.port && !x.username && HOST.test(x.hostname) ? x : null; } catch { return null; } };

function fromUrl(url) {
  let u; try { u = decodeURIComponent(url.replace(/\+/g, ' ')); } catch { u = url; }
  const N = '(-?\\d{1,3}\\.\\d+)';
  const pin = [...u.matchAll(new RegExp(`!3d${N}!4d${N}`, 'g'))].pop()
    || u.match(new RegExp(`[?&](?:q|query|ll|destination)=(?:loc:)?${N},\\s*${N}`)) || u.match(new RegExp(`/(?:search|place|dir/)/?${N},\\s*${N}`));
  const m = pin || u.match(new RegExp(`@${N},${N}`));
  if (!m) return null;
  const latitude = Number(m[1]); const longitude = Number(m[2]);
  // approx: only the middle of the map was in the link, not the pin itself
  return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? { latitude, longitude, approx: !pin } : null;
}

async function readLink(link, fetchFn = fetch) {
  let u = okUrl(link);
  if (!u) return { error: 'This is not a Google Maps link.' };
  for (let i = 0; i < 6; i += 1) {
    const p = fromUrl(u.href);
    if (p) return p;
    let res;
    try { res = await fetchFn(u.href, { redirect: 'manual', signal: AbortSignal.timeout(8000) }); } catch { return { error: 'Google Maps could not be reached. Check the internet connection.' }; }
    const next = res.headers.get('location');
    if (!(res.status >= 300 && res.status < 400 && next)) break;
    // A consent page carries the real address inside it.
    let target; try { target = new URL(next, u); } catch { break; }
    if (target.hostname === 'consent.google.com') { try { target = new URL(target.searchParams.get('continue')); } catch { break; } }
    u = okUrl(target.href);
    if (!u) break;
  }
  return { error: 'The link opened but has no exact position in it. Type the coordinates.' };
}
module.exports = { readLink, fromUrl };
