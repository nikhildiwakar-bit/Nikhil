import * as THREE from 'three';
import SHOES from '@/lib/shoes';
import { canvasTexture, clamp, lerp, smooth } from './util';
import { loadModel, shoeMaterial } from './shoe';

// Upper aur sole ke beech ki seam: [x, y] aedi se panje tak, side view se naapi hui.
const SEAMS = {
  robin: [[-0.5, 0.112], [-0.1, 0.1], [0.1, 0.075], [0.3, 0.1], [0.5, 0.165]], oriole: [[-0.5, 0.085], [0, 0.08], [0.3, 0.075], [0.5, 0.1]],
  magpie: [[-0.5, 0.09], [0, 0.07], [0.3, 0.08], [0.5, 0.11]], parakeet: [[-0.5, 0.09], [0, 0.085], [0.5, 0.125]],
  cardinal: [[-0.5, 0.105], [0, 0.1], [0.3, 0.12], [0.5, 0.165]], starling: [[-0.5, 0.1], [0, 0.085], [0.5, 0.12]],
  rook: [[-0.5, 0.125], [-0.1, 0.105], [0.1, 0.085], [0.3, 0.1], [0.5, 0.13]], wren: [[-0.5, 0.105], [-0.1, 0.085], [0.1, 0.05], [0.3, 0.065], [0.5, 0.11]],
  jackdaw: [[-0.5, 0.105], [0, 0.095], [0.5, 0.115]], macaw: [[-0.5, 0.1], [0.5, 0.1]], flamingo: [[-0.5, 0.075], [0, 0.075], [0.5, 0.12]],
  jay: [[-0.5, 0.085], [0, 0.09], [0.5, 0.125]], raven: [[-0.5, 0.11], [0, 0.1], [0.5, 0.13]],
};
const DEFAULT = [[-0.5, 0.12], [0, 0.1], [0.5, 0.12]];
function seamOf(model) {
  const p = SEAMS[model] ?? DEFAULT;
  return (x) => { let i = 1; while (i < p.length - 1 && x > p[i][0]) i++; const a = p[i - 1], b = p[i]; return lerp(a[1], b[1], clamp((x - a[0]) / (b[0] - a[0]))); };
}

// Har triangle jo seam ko paar karta hai use kaato: do asli tukde aur kati hui kinaari milti hai.
function cut(geometry, seam) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry, names = ['position', 'normal', 'uv'].filter((n) => g.attributes[n]);
  const src = names.map((n) => g.attributes[n]), out = [names.map(() => []), names.map(() => [])], edge = [];
  const read = (i) => src.map((a) => Array.from({ length: a.itemSize }, (_, k) => a.getComponent(i, k)));
  const mix = (a, b, t) => a.map((v, n) => v.map((x, k) => lerp(x, b[n][k], t)));
  const push = (side, v) => v.forEach((c, n) => out[side][n].push(...c));
  for (let i = 0; i < src[0].count; i += 3) {
    const v = [read(i), read(i + 1), read(i + 2)], d = v.map((q) => q[0][1] - seam(q[0][0]));
    const sides = [[], []];
    for (let k = 0; k < 3; k++) {
      const n = (k + 1) % 3; sides[d[k] >= 0 ? 0 : 1].push(v[k]);
      if (d[k] >= 0 !== d[n] >= 0) { const m = mix(v[k], v[n], d[k] / (d[k] - d[n])); sides[0].push(m); sides[1].push(m); edge.push(m[0]); }
    }
    sides.forEach((poly, s) => { for (let k = 2; k < poly.length; k++) { push(s, poly[0]); push(s, poly[k - 1]); push(s, poly[k]); } });
  }
  const parts = out.map((o) => { const r = new THREE.BufferGeometry(); names.forEach((n, k) => r.setAttribute(n, new THREE.Float32BufferAttribute(o[k], src[k].itemSize))); return r; });
  return { upper: parts[0], sole: parts[1], edge };
}

const N = 44;
// Kinaari se pair ka nishaan: har x par z ki had.
function footprint(cuts) {
  // har kati triangle do bindu deti hai: unke beech bhi naapo, warna kinaari tooti hui banti hai
  const edge = []; for (let i = 0; i + 1 < cuts.length; i += 2) for (let k = 0; k <= 8; k++) edge.push(cuts[i].map((v, n) => lerp(v, cuts[i + 1][n], k / 8)));
  const bins = Array.from({ length: N }, () => [Infinity, -Infinity]);
  let x0 = Infinity, x1 = -Infinity; edge.forEach(([x]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); });
  x0 += 0.025; x1 -= 0.02;
  edge.forEach(([x, , z]) => { const b = bins[clamp(Math.floor(((x - x0) / (x1 - x0)) * N), 0, N - 1)]; b[0] = Math.min(b[0], z); b[1] = Math.max(b[1], z); });
  for (let i = 0; i < N; i++) if (bins[i][0] > bins[i][1]) bins[i] = [...(bins[i - 1] ?? [-0.02, 0.02])];
  const at = (t, k) => { let s = 0, w = 0; for (let j = -2; j <= 2; j++) { s += bins[clamp(Math.round(t * (N - 1)) + j, 0, N - 1)][k]; w++; } return s / w; };
  return Array.from({ length: N }, (_, i) => {
    const t = i / (N - 1), round = Math.sqrt(clamp(1 - Math.pow(Math.abs(t * 2 - 1), 7)));
    const a = at(t, 0), b = at(t, 1), c = (a + b) / 2, h = ((b - a) / 2) * 0.94 * round;
    return { x: lerp(x0, x1, t), a: c - h, b: c + h };
  });
}

// Pair ke aakaar ki patli thaali, jo seam ke saath mudti hai.
function slab(fp, y, thick) {
  const pos = [], uv = [], idx = [], n = fp.length, W = 7;
  for (const top of [1, 0]) fp.forEach((p) => { for (let j = 0; j < W; j++) { const v = j / (W - 1); pos.push(p.x, y(p.x) + (top ? thick : 0), lerp(p.a, p.b, v)); uv.push(p.x + 0.5, lerp(p.a, p.b, v) + 0.5); } });
  const q = (a, b, c, d) => idx.push(a, b, c, a, c, d), o = n * W;
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < W - 1; j++) { const a = i * W + j; q(a, a + 1, a + W + 1, a + W); q(o + a, o + a + W, o + a + W + 1, o + a + 1); }
    const l = i * W, r = l + W - 1; q(l, l + W, o + l + W, o + l); q(r, o + r, o + r + W, r + W);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  const flat = g.toNonIndexed(); flat.computeVertexNormals(); return flat;
}

function sock(fp, seam, geometry) {
  const top = new Array(N).fill(0), p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) { const k = clamp(Math.round(((p.getX(i) - fp[0].x) / (fp[N - 1].x - fp[0].x)) * (N - 1)), 0, N - 1); if (Math.abs(p.getZ(i)) < 0.12) top[k] = Math.max(top[k], p.getY(i)); }
  const cap = geometry.boundingBox.max.y * 0.72;
  const h = top.map((_, i) => { let s = 0, c = 0; for (let j = -6; j <= 6; j++) if (top[i + j] !== undefined) { s += Math.min(top[i + j], cap); c++; } return s / c; });
  const pos = [], uv = [], idx = [], W = 26;
  fp.forEach((q, i) => { for (let j = 0; j < W; j++) {
    const a = (j / (W - 1)) * Math.PI, c = (q.a + q.b) / 2, w = ((q.b - q.a) / 2) * 0.95, y = seam(q.x), up = Math.pow(Math.sin(a), 0.62);
    pos.push(q.x * 0.97, lerp(y, Math.max(y + 0.01, h[i] * 0.93), up), c + Math.sign(Math.cos(a)) * Math.pow(Math.abs(Math.cos(a)), 0.8) * w); uv.push(q.x * 9, j / 3.2);
  } });
  for (let i = 0; i < N - 1; i++) for (let j = 0; j < W - 1; j++) { const a = i * W + j; idx.push(a, a + 1, a + W, a + 1, a + W + 1, a + W); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

const cache = new Map();
const HEIGHT = [0.74, 0.55, 0.43, 0.23, 0]; // Upper, Sock, Footbed, Springs, Sole: khulne par kitna upar

// Chuna hua joota: band ho to poora scan, khule to paanch parat.
export class Hero {
  constructor() { this.group = new THREE.Group(); this.parts = []; this.open = 0; this.active = [0, 0, 0, 0, 0]; this.index = -1; }
  async show(index) {
    if (index === this.index) return; this.index = index;
    const shoe = SHOES[index], { geometry, material } = await loadModel(shoe.model);
    if (index !== this.index) return;
    if (!cache.has(shoe.model)) {
      const seam = seamOf(shoe.model), c = cut(geometry, seam), fp = footprint(c.edge);
      const pins = []; for (let x = 0; x < 23; x++) { const q = fp[Math.round(2 + (x / 22) * (N - 5))], rows = 6; for (let j = 0; j < rows; j++) pins.push([q.x, lerp(q.a + 0.015, q.b - 0.015, j / (rows - 1))]); }
      cache.set(shoe.model, { ...c, seam, pins, bed: slab(fp, (x) => seam(x) - 0.02, 0.022), plate: slab(fp, (x) => seam(x) * 0.6 - 0.03, 0.013), sock: sock(fp, seam, geometry) });
    }
    const k = cache.get(shoe.model), mat = shoeMaterial(material);
    this.group.clear(); this.whole = new THREE.Mesh(geometry, mat); this.u = mat.userData.u;
    const knit = canvasTexture(128, 128, (c) => { c.fillStyle = '#fff'; c.fillRect(0, 0, 128, 128); c.strokeStyle = 'rgba(0,0,0,.28)'; c.lineWidth = 3; for (let i = -128; i < 256; i += 64) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + 128, 128); c.moveTo(i + 128, 0); c.lineTo(i, 128); c.stroke(); } });
    knit.wrapS = knit.wrapT = THREE.RepeatWrapping;
    const white = new THREE.MeshStandardMaterial({ color: '#f4f0ea', roughness: 0.6, side: THREE.DoubleSide });
    const springs = new THREE.Group(), lower = new THREE.Mesh(k.plate, white), upper = new THREE.Mesh(k.plate, white); upper.position.y = 0.085;
    const pin = new THREE.LatheGeometry([[0.0105, 0], [0.006, 0.03], [0.006, 0.05], [0.0105, 0.078]].map(([x, y]) => new THREE.Vector2(x, y)), 8);
    const pins = new THREE.InstancedMesh(pin, new THREE.MeshStandardMaterial({ color: shoe.sun, roughness: 0.35 }), k.pins.length), m = new THREE.Matrix4();
    k.pins.forEach(([x, z], i) => pins.setMatrixAt(i, m.makeTranslation(x, k.seam(x) * 0.6 - 0.02, z)));
    springs.add(lower, upper, pins);
    this.parts = [new THREE.Mesh(k.upper, mat), new THREE.Mesh(k.sock, new THREE.MeshStandardMaterial({ color: shoe.plate, map: knit, roughness: 0.85, side: THREE.DoubleSide })), new THREE.Mesh(k.bed, white), springs, new THREE.Mesh(k.sole, mat)];
    this.group.add(this.whole, ...this.parts);
    this.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.pose();
  }
  // open 0..1; active[i] 0..1 = parat i kitni aage aayi hai
  pose() {
    if (!this.whole) return;
    const closed = this.open < 0.004; this.whole.visible = closed;
    this.parts.forEach((p, i) => {
      p.visible = !closed && (this.open > 0.12 || i === 0 || i === 4);
      const o = smooth(this.open), a = smooth(this.active[i]);
      p.position.set(0, HEIGHT[i] * o + a * 0.03, a * 0.42); p.rotation.set(a * (i === 0 ? 0.05 : 0.32), a * -0.42, 0);
    });
  }
}
