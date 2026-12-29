// The compulsory selfie. Opens the front camera and gives back a small JPEG as base64, or null when the coach closes it.
// Only the live camera is used: there is no way to choose an old picture.
import { html, $, modal } from '/js/ui.js';

const problem = (e) => ({
  NotAllowedError: 'Camera permission is blocked. Allow the camera for this app in your phone or browser settings, then try again.',
  NotFoundError: 'No camera was found on this device.',
  NotReadableError: 'Another app is using the camera. Close it and try again.',
}[e?.name] || 'The camera could not be opened. Try again.');

function snap(video) {
  const c = document.createElement('canvas'); const side = Math.min(video.videoWidth, video.videoHeight); c.width = 480; c.height = 480;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2, side, side, 0, 0, 480, 480);
  const d = g.getImageData(0, 0, 480, 480).data; let sum = 0; let n = 0;
  for (let i = 0; i < d.length; i += 160) { sum += d[i] + d[i + 1] + d[i + 2]; n += 3; }
  if (sum / n < 18) throw new Error('The picture is too dark. Uncover the camera or move to a brighter place.');
  let q = 0.7; let out;
  do { out = c.toDataURL('image/jpeg', q).split(',')[1]; q -= 0.15; } while (out.length > 80000 && q > 0.1);
  return { canvas: c, data: out };
}

export function takeSelfie(action) {
  return new Promise((resolve) => {
    const m = modal({ title: `Selfie to ${action}`, closeLabel: 'Cancel', body: html`<div class="selfie" data-box><video autoplay muted playsinline aria-label="Camera"></video></div>
      <p class="selfie__note" data-note role="status">Opening the camera…</p><div class="selfie__row"><button class="btn btn--primary btn--block" type="button" data-snap disabled>Take selfie</button><button class="btn" type="button" data-again hidden>Take again</button><button class="btn btn--primary" type="button" data-use hidden>Use and ${action}</button></div>` });
    m.el.classList.add('m-sheet');
    const [box, video, note, shot, again, use] = ['[data-box]', 'video', '[data-note]', '[data-snap]', '[data-again]', '[data-use]'].map((s) => $(s, m.el));
    let stream = null; let picture = null; let answer = null;
    const say = (text, bad = false) => { note.textContent = text; note.classList.toggle('text-red', bad); };
    const stop = () => stream?.getTracks().forEach((t) => t.stop());
    // Closed in any way: the camera goes off and the caller hears about it.
    const gone = new MutationObserver(() => { if (m.el.isConnected) return; gone.disconnect(); stop(); resolve(answer); });
    gone.observe(document.body, { childList: true });
    const live = (on) => { video.hidden = !on; $('canvas', box)?.remove(); shot.hidden = !on; again.hidden = use.hidden = on; };
    shot.addEventListener('click', () => {
      try { picture = snap(video); } catch (e) { return say(e.message, true); }
      live(false); box.append(picture.canvas); say('Is your face clear?'); use.focus();
    });
    again.addEventListener('click', () => { picture = null; live(true); say('Keep your face in the frame.'); shot.focus(); });
    use.addEventListener('click', () => { answer = picture?.data || null; m.close(true); });
    if (!navigator.mediaDevices?.getUserMedia) { say(window.isSecureContext ? 'This browser cannot open the camera. Use Chrome or Safari.' : 'The camera needs a secure (https) connection. Open the app over https.', true); return; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 960 } }, audio: false }).then((s) => {
      stream = s; if (!m.el.isConnected) return stop();
      video.addEventListener('playing', () => { shot.disabled = false; say('Keep your face in the frame.'); }, { once: true });
      video.srcObject = s; return video.play();
    }).catch((e) => say(problem(e), true));
  });
}
