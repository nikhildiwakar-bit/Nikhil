// Choose which part of a picture becomes the profile photo: drag to move, pinch or slide to zoom.
// Gives back a 400 x 400 JPEG, or null when it is closed.
import { html, $, modal } from '/js/ui.js';

const SIDE = 640; const OUT = 400; const MAX_ZOOM = 4;

async function open(file) {
  let img;
  try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw new Error('This picture could not be opened. Choose a JPG or PNG photo.'); }
  // A big camera picture is made smaller once, so moving it stays smooth.
  const k = Math.min(1, 2000 / Math.max(img.width, img.height)); const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height); img.close();
  return c;
}

export async function cropPhoto(file, save, hint = 'Drag the photo so your face is inside the circle.') {
  const img = await open(file);
  const m = modal({ title: 'Crop photo', submitLabel: 'Save photo', busyLabel: 'Saving…', body: html`<div class="crop"><canvas width="${SIDE}" height="${SIDE}" tabindex="0" role="img" aria-label="The photo. Drag to move it, or use the arrow keys." data-view></canvas><span aria-hidden="true"></span></div>
      <label class="crop__zoom"><span>Zoom</span><input type="range" min="1" max="${MAX_ZOOM}" step="0.01" value="1" data-zoom></label><p class="muted small center">${hint}</p>`,
    onSubmit: async () => {
      const c = document.createElement('canvas'); c.width = c.height = OUT; draw(c.getContext('2d'), OUT);
      const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
      if (!blob) throw new Error('This picture could not be prepared. Try another one.');
      await save(blob);
    } });
  m.el.classList.add('m-sheet');
  const view = $('[data-view]', m.el); const range = $('[data-zoom]', m.el); const g = view.getContext('2d');
  // x, y: the point of the picture in the middle; side: how much of the picture fits across at zoom 1.
  const side = Math.min(img.width, img.height); let zoom = 1; let x = img.width / 2; let y = img.height / 2;
  function draw(to, size) {
    const s = side / zoom; to.fillStyle = '#fff'; to.fillRect(0, 0, size, size); to.imageSmoothingQuality = 'high';
    to.drawImage(img, x - s / 2, y - s / 2, s, s, 0, 0, size, size);
  }
  function place() { // the picture always fills the square
    const h = side / zoom / 2; x = Math.min(img.width - h, Math.max(h, x)); y = Math.min(img.height - h, Math.max(h, y)); draw(g, SIDE);
  }
  const setZoom = (z) => { zoom = Math.min(MAX_ZOOM, Math.max(1, z)); range.value = zoom; place(); };
  const move = (dx, dy) => { const k = side / zoom / view.clientWidth; x -= dx * k; y -= dy * k; place(); };
  const fingers = new Map(); let gap = 0;
  const apart = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  view.addEventListener('pointerdown', (e) => { view.setPointerCapture(e.pointerId); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (fingers.size === 2) gap = apart(); });
  view.addEventListener('pointermove', (e) => {
    const p = fingers.get(e.pointerId); if (!p) return;
    const dx = (e.clientX - p.x) / fingers.size; const dy = (e.clientY - p.y) / fingers.size; p.x = e.clientX; p.y = e.clientY;
    if (fingers.size === 2) { const now = apart(); if (gap > 0) setZoom(zoom * (now / gap)); gap = now; }
    move(dx, dy);
  });
  const up = (e) => fingers.delete(e.pointerId); view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
  view.addEventListener('wheel', (e) => { e.preventDefault(); setZoom(zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08)); }, { passive: false });
  view.addEventListener('keydown', (e) => { const d = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[e.key]; if (d) { e.preventDefault(); move(...d); } });
  range.addEventListener('input', () => setZoom(Number(range.value)));
  place();
  return m;
}
