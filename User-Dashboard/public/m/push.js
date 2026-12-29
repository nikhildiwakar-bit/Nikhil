// Notifications for this phone. The phone app keeps them on by itself (keepOn); the website has a button.
import { api } from '/js/api.js';

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIos = () => /iPhone|iPad/.test(navigator.userAgent);
const toBytes = (b64) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const save = (sub) => { const { endpoint, keys } = sub.toJSON(); return api.post('/push/subscribe', { endpoint, keys }); };
const current = async () => (await navigator.serviceWorker.getRegistration('/m/'))?.pushManager.getSubscription();

// 'on', 'off', 'blocked' or 'unsupported', with the sentence to show.
export async function reminderState() {
  if (!supported()) return { state: 'unsupported', text: isIos() ? 'On iPhone, first add this app to the Home Screen and open it from there.' : window.isSecureContext ? 'This browser cannot show reminders. Use Chrome.' : 'Reminders need the secure (https) address of this app.' };
  if (Notification.permission === 'denied') return { state: 'blocked', text: 'Notifications are blocked. Allow them for this app in your phone settings.' };
  const sub = Notification.permission === 'granted' ? await current() : null;
  if (!sub) return { state: 'off', text: 'Get told 5 minutes before check-in and check-out, if you forget, when a month is locked, and about observations.' };
  await save(sub); // also hands the phone over to whoever is signed in now
  return { state: 'on', text: 'On for this phone: 5 minutes before check-in and check-out, if you forget, when a month is locked, and about observations.' };
}

// Works on the phone app and on the admin website: both share one worker.
async function worker() {
  const reg = await navigator.serviceWorker.register('/m/sw.js', { scope: '/m/' });
  const w = reg.active ? null : reg.installing || reg.waiting;
  if (w) await new Promise((ok) => { w.addEventListener('statechange', () => { if (w.state === 'activated') ok(); }); if (w.state === 'activated') ok(); });
  return reg;
}

export async function turnOn() {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Allow notifications to get reminders.');
  const reg = await worker();
  const { key } = await api.get('/push/key');
  let sub;
  try { sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(key) }); } catch {
    await (await reg.pushManager.getSubscription())?.unsubscribe(); // left over from an older server key
    try { sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(key) }); } catch { throw new Error('This phone could not turn on reminders. Check the internet connection and try again.'); }
  }
  await save(sub);
}

export async function turnOff() {
  if (!supported()) return;
  const sub = await current();
  if (!sub) return;
  await api.post('/push/unsubscribe', { endpoint: sub.endpoint });
  await sub.unsubscribe();
}

// Always on, with no switch. A phone lets an app send notifications only after its owner taps Allow once, and shows that
// question only after a tap, so it is asked at the first tap. Taps that open the camera are left alone.
const BUSY = '[data-punch], [data-trip-start], [data-trip-end], [data-snap], [data-again], [data-use], [data-logout]';
let waiting = null;
export function keepOn() {
  if (waiting) { document.removeEventListener('click', waiting); waiting = null; }
  if (!supported() || Notification.permission === 'denied') return;
  const on = () => turnOn().catch((e) => console.warn('Notifications:', e.message));
  if (Notification.permission === 'granted') { on(); return; }
  waiting = (e) => { if (e.target.closest(BUSY)) return; document.removeEventListener('click', waiting); waiting = null; on(); };
  document.addEventListener('click', waiting);
}
export const stopAsking = () => { if (waiting) { document.removeEventListener('click', waiting); waiting = null; } };
