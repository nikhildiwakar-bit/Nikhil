import { canvasTexture } from './util';

// Haath se bani chalti-phirti chidiyan (canvas par). Apni video lagani ho to README dekho.
const B = {
  robin: { bg: ['#40552f', '#1d2a18', '#7b8c4d'], body: '#8a7a60', chest: '#ef6a1d', head: '#7c6d56', face: '#ef6a1d', belly: '#efe8d8', beak: '#3b3128' },
  flamingo: { bg: ['#8f9aa0', '#b48f6c', '#c9bba7'], body: '#f7a2ad', chest: '#fbb7bd', head: '#f8a5b0', face: '#fbc3c6', beak: '#f7c9c4' },
  macaw: { bg: ['#51602a', '#2a3a18', '#a08a3a'], body: '#1766c9', chest: '#ffb21a', head: '#1f78d6', face: '#f5eee6', beak: '#1d1c20' },
  cardinal: { bg: ['#5d8a35', '#274216', '#a7cc62'], body: '#c5121d', chest: '#e0222c', head: '#d81a25', face: '#1b0d0d', beak: '#ff7a33' },
  raven: { bg: ['#8d9298', '#4d5157', '#c8ccd0'], body: '#17181c', chest: '#23252b', head: '#1b1c21', face: '#1b1c21', beak: '#0c0c0e' },
};
const rnd = (n) => { const x = Math.sin(n * 91.7) * 43758.5; return x - Math.floor(x); };

function feathers(c, x, y, w, h, color, n, a = 0.18) {
  c.save(); c.strokeStyle = color; c.lineCap = 'round'; for (let i = 0; i < n; i++) { const px = x + (rnd(i) - 0.5) * w, py = y + (rnd(i + 50) - 0.5) * h; c.globalAlpha = a * (0.4 + rnd(i + 9)); c.lineWidth = 2 + rnd(i + 3) * 3; c.beginPath(); c.moveTo(px, py); c.quadraticCurveTo(px + 5, py + 13, px + 1, py + 26); c.stroke(); } c.restore();
}
function eye(c, x, y, r, shut, ring) {
  if (ring) { c.fillStyle = ring; c.beginPath(); c.arc(x, y, r * 1.55, 0, 7); c.fill(); } c.fillStyle = '#0c0a09'; c.beginPath(); c.ellipse(x, y, r, Math.max(1.5, r * (1 - shut)), 0, 0, 7); c.fill(); if (shut < 0.5) { c.fillStyle = '#fff'; c.beginPath(); c.arc(x - r * 0.3, y - r * 0.35, r * 0.27, 0, 7); c.fill(); }
}
const grad = (c, x, y, r, a, b) => { const g = c.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.1, x, y, r * 1.2); g.addColorStop(0, a); g.addColorStop(1, b); return g; };
const dark = (hex, k) => '#' + [1, 3, 5].map((i) => Math.round(Math.min(255, parseInt(hex.slice(i, i + 2), 16) * k)).toString(16).padStart(2, '0')).join('');

function paint(c, id, t, back) {
  const b = B[id], W = 512, H = 640; c.drawImage(back, Math.sin(t * 0.25) * 8 - 10, -10);
  const beat = Math.floor(t * 0.9), k = t * 0.9 - beat, turn = (rnd(beat) - 0.5) * 2, prev = (rnd(beat - 1) - 0.5) * 2, e = Math.min(1, k * 6), nod = prev + (turn - prev) * e * e * (3 - 2 * e), breath = Math.sin(t * 2.4) * 3, blink = (t % 3.1) < 0.14 ? 1 : 0;
  c.save();
  if (id === 'flamingo') {
    c.lineCap = 'round'; const hx = 250 + nod * 12, hy = 170 + nod * 7;
    c.fillStyle = grad(c, 380, 620, 200, '#ffc0c5', '#e77f92'); c.beginPath(); c.ellipse(390, 640 + breath, 210, 150, -0.2, 0, 7); c.fill(); feathers(c, 390, 600, 300, 160, '#d85f78', 90, 0.4);
    for (const [w, col] of [[74, '#e88495'], [60, '#f7a2ad'], [26, '#ffc3c7']]) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(400, 600); c.bezierCurveTo(240, 480, 490, 360, 430, 230); c.bezierCurveTo(410, 130, 330, 120, hx + 30, hy); c.stroke(); }
    c.fillStyle = grad(c, hx, hy, 70, '#ffc5c9', '#ee93a1'); c.beginPath(); c.ellipse(hx, hy, 66, 50, -0.25, 0, 7); c.fill();
    c.fillStyle = '#f9d3cb'; c.beginPath(); c.moveTo(hx - 34, hy - 34); c.quadraticCurveTo(hx - 135, hy - 8, hx - 128, hy + 78); c.quadraticCurveTo(hx - 92, hy + 62, hx - 28, hy + 40); c.fill();
    c.fillStyle = '#17110f'; c.beginPath(); c.moveTo(hx - 113, hy + 18); c.quadraticCurveTo(hx - 142, hy + 70, hx - 118, hy + 132); c.quadraticCurveTo(hx - 82, hy + 96, hx - 76, hy + 52); c.fill();
    c.strokeStyle = '#a9545f'; c.lineWidth = 3; c.beginPath(); c.moveTo(hx - 34, hy + 14); c.quadraticCurveTo(hx - 84, hy + 12, hx - 112, hy + 66); c.stroke(); eye(c, hx + 10, hy - 10, 9, blink, '#f2d94a');
  } else {
    const hx = 262 + nod * 16, hy = (id === 'cardinal' ? 235 : 215) + breath * 0.5, r = id === 'raven' ? 88 : id === 'macaw' ? 112 : 98;
    c.fillStyle = dark(b.body, 0.6); c.beginPath(); c.moveTo(330, 500); c.lineTo(470, 700); c.lineTo(330, 700); c.fill();
    c.fillStyle = grad(c, 270, 430, 200, dark(b.body, 1.25), dark(b.body, 0.62)); c.beginPath(); c.ellipse(275, 460 + breath, 158, 220, 0.08, 0, 7); c.fill();
    c.fillStyle = grad(c, 240, 420, 150, dark(b.chest, 1.15), dark(b.chest, 0.72)); c.beginPath(); c.ellipse(228, 410 + breath, 106, 150, 0.05, 0, 7); c.fill();
    if (b.belly) { c.fillStyle = b.belly; c.beginPath(); c.ellipse(235, 580 + breath, 100, 92, 0, 0, 7); c.fill(); }
    feathers(c, 235, 430, 190, 260, dark(b.chest, 0.5), 120, 0.3); c.fillStyle = grad(c, 390, 450, 130, dark(b.body, 1.1), dark(b.body, 0.5)); c.beginPath(); c.ellipse(376, 480 + breath, 62, 168, -0.16, 0, 7); c.fill(); feathers(c, 376, 480, 90, 270, dark(b.body, 0.3), 80, 0.5);
    if (id === 'cardinal') { c.fillStyle = b.head; c.beginPath(); c.moveTo(hx - 66, hy - 60); c.quadraticCurveTo(hx + 10, hy - 200 - nod * 9, hx + 74, hy - 190); c.quadraticCurveTo(hx + 60, hy - 90, hx + 96, hy - 6); c.fill(); }
    c.fillStyle = grad(c, hx, hy, r, dark(b.head, 1.3), dark(b.head, 0.72)); c.beginPath(); c.ellipse(hx, hy, r, r * 0.95, 0, 0, 7); c.fill(); feathers(c, hx + 10, hy - 20, r * 1.5, r * 1.3, dark(b.head, 0.5), 60, 0.28);
    if (id === 'robin') { c.fillStyle = b.face; c.beginPath(); c.ellipse(hx - 40, hy + 26, 66, 74, 0.3, 0, 7); c.fill(); }
    if (id === 'macaw') { c.fillStyle = b.face; c.beginPath(); c.ellipse(hx - 34, hy + 10, 62, 58, 0, 0, 7); c.fill(); c.strokeStyle = '#2a2320'; c.lineWidth = 2.5; for (let i = 0; i < 5; i++) { c.beginPath(); c.arc(hx - 34, hy + 4, 22 + i * 9, 0.5, 2.1); c.stroke(); } c.fillStyle = '#4ba64a'; c.beginPath(); c.ellipse(hx - 40, hy - 74, 58, 26, -0.25, 0, 7); c.fill(); }
    if (id === 'cardinal') { c.fillStyle = b.face; c.beginPath(); c.ellipse(hx - 76, hy + 24, 38, 46, 0, 0, 7); c.fill(); }
    c.fillStyle = b.beak; c.beginPath();
    if (id === 'macaw') { c.moveTo(hx - 66, hy - 34); c.bezierCurveTo(hx - 172, hy - 40, hx - 176, hy + 60, hx - 128, hy + 128); c.bezierCurveTo(hx - 126, hy + 80, hx - 96, hy + 64, hx - 66, hy + 58); }
    else if (id === 'raven') { c.moveTo(hx - 62, hy - 30); c.bezierCurveTo(hx - 130, hy - 40, hx - 192, hy - 8, hx - 204, hy + 34); c.quadraticCurveTo(hx - 130, hy + 34, hx - 58, hy + 40); }
    else { const l = id === 'cardinal' ? 66 : 52; c.moveTo(hx - 84, hy - 8); c.quadraticCurveTo(hx - 84 - l * 0.7, hy - 2, hx - 84 - l, hy + 24); c.quadraticCurveTo(hx - 100, hy + 40, hx - 80, hy + 40); }
    c.fill(); c.strokeStyle = 'rgba(0,0,0,.4)'; c.lineWidth = 3; c.beginPath(); c.moveTo(hx - 72, hy + 16); c.lineTo(hx - (id === 'raven' ? 190 : 122), hy + 24); c.stroke(); eye(c, hx - 34, hy - 12, id === 'macaw' ? 10 : 14, blink, id === 'macaw' ? '#f2df6a' : null);
  }
  c.restore(); const v = c.createRadialGradient(W / 2, H / 2, 180, W / 2, H / 2, 430); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.42)'); c.fillStyle = v; c.fillRect(0, 0, W, H);
}

export function createBird(id) {
  const back = document.createElement('canvas'); back.width = 540; back.height = 670; const g = back.getContext('2d'), [a, b, d] = B[id].bg, l = g.createLinearGradient(0, 0, 0, 670); l.addColorStop(0, a); l.addColorStop(1, b); g.fillStyle = l; g.fillRect(0, 0, 540, 670); g.filter = 'blur(14px)';
  for (let i = 0; i < 46; i++) { g.globalAlpha = 0.13 + rnd(i) * 0.25; g.fillStyle = i % 3 ? d : b; g.beginPath(); g.ellipse(rnd(i + 1) * 540, rnd(i + 2) * 670, 20 + rnd(i + 5) * 60, 14 + rnd(i + 7) * 44, rnd(i) * 3, 0, 7); g.fill(); }
  let ctx; const tex = canvasTexture(512, 640, (c) => { ctx = c; paint(c, id, 0, back); }), off = rnd(id.length) * 5; let last = 0;
  tex.userData.play = (t) => { if (t - last < 1 / 20) return; last = t; paint(ctx, id, t + off, back); tex.needsUpdate = true; }; return tex;
}
