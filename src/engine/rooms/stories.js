import * as THREE from 'three';
import gsap from 'gsap';
import SHOES, { byId } from '@/lib/shoes';
import STORIES from '@/lib/stories';
import { Room, TAN, calm, canvasTexture, clamp, damp, smooth } from '../util';
import { createShoe } from '../shoe';

const N = STORIES.length, PW = 1.5, PH = 1.0, BW = 2.9, BH = 0.52, BD = 0.62;

// Chhe "photo": apne hi jooton ki tasveerein, isi engine se kheenchi hui.
const SETS = [
  { bg: '#26455a', floor: '#1c3342', shoes: [['cardinal', -0.42, 0, 0, 0.5, 0], ['cardinal', 0.42, 0, 0.25, 0.9, 0]], cam: [0.2, 1.5, 2.7], look: [0, 0.18, 0.05], rain: true },
  { bg: '#e9c46a', floor: '#e3b750', shoes: [['macaw', 0, 0, 0, -0.5, 0]], cam: [0.5, 1.15, 1.35], look: [0.02, 0.28, 0] },
  { bg: '#e76f51', floor: '#d95f41', shoes: [['jay', -0.38, 0, 0, 1.15, 0], ['jay', 0.32, 0, 0.1, 1.4, 0]], cam: [0, 0.75, 3], look: [0, 0.22, 0] },
  { bg: '#b8dfd0', floor: '#a4d2c1', shoes: [['rook', -0.45, 0.42, 0, 0.25, -1.45], ['rook', 0.5, 0.42, 0.05, 0.1, -1.55]], cam: [0, 0.7, 2.9], look: [0, 0.38, 0] },
  { bg: '#6d4bb8', floor: '#5d3da6', shoes: [['starling', -0.62, 0, -0.35, 0.35, 0], ['flamingo', 0.05, 0, 0.1, 0.35, 0], ['parakeet', 0.72, 0, 0.55, 0.35, 0]], cam: [-0.4, 1.35, 3.3], look: [0.05, 0.12, 0] },
  { bg: '#f4d6df', floor: '#eec5d2', shoes: [['magpie', 0, 0, 0, 0.35, 0.22]], cam: [0, 0.5, 2.2], look: [0, 0.27, 0], bubbles: true },
];

export default class Stories extends Room {
  constructor(engine) {
    super(engine, { floor: -0.78, veil: 0.84 }); this.i = 0; this.lift = 0; this.turn = 0; this.lidOpen = 0; this.box = new THREE.Group(); this.box.position.set(0.18, -0.78, 0); this.content.add(this.box);
    this.color = new THREE.Color(STORIES[0].box); const card = (this.card = new THREE.MeshStandardMaterial({ color: this.color, roughness: 0.7, side: THREE.DoubleSide })), wall = (w, h, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), card); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; this.box.add(m); return m; };
    wall(BW, BH, 0.02, 0, BH / 2, BD / 2); wall(BW, BH, 0.02, 0, BH / 2, -BD / 2); wall(0.02, BH, BD, -BW / 2, BH / 2, 0); wall(0.02, BH, BD, BW / 2, BH / 2, 0); wall(BW, 0.02, BD, 0, 0.01, 0);
    this.lid = new THREE.Group(); [[BW + 0.06, 0.02, BD + 0.06, 0, 0.13, 0], [BW + 0.06, 0.14, 0.02, 0, 0.07, BD / 2 + 0.03], [BW + 0.06, 0.14, 0.02, 0, 0.07, -BD / 2 - 0.03], [0.02, 0.14, BD + 0.06, BW / 2 + 0.03, 0.07, 0], [0.02, 0.14, BD + 0.06, -BW / 2 - 0.03, 0.07, 0]].forEach(([w, h, d, x, y, z]) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), card); m.position.set(x, y, z); m.castShadow = true; this.lid.add(m); }); this.box.add(this.lid);
    // naam ki patti, purane station board ki tarah palat-ti hai
    this.signs = STORIES.map((s) => canvasTexture(2048, 340, (c, w, h) => { let px = 250; c.fillStyle = '#f3e8d6'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `${px}px "Special Gothic Condensed One"`; const m = c.measureText(s.title).width; if (m > w * 0.92) c.font = `${(px * w * 0.92) / m}px "Special Gothic Condensed One"`; c.fillText(s.title, w / 2, h / 2 + 8); }));
    this.sign = new THREE.Mesh(new THREE.PlaneGeometry(BW * 0.95, BW * 0.95 * (340 / 2048)), new THREE.MeshBasicMaterial({ map: this.signs[0], transparent: true, toneMapped: false })); this.sign.position.set(0, BH / 2, BD / 2 + 0.014); this.box.add(this.sign);
    const t = new THREE.PlaneGeometry(BW * 0.97, 0.3, 46, 3), tp = t.attributes.position; for (let i = 0; i < tp.count; i++) { const r = Math.abs(Math.sin(i * 78.2) * 437.5) % 1; tp.setXYZ(i, tp.getX(i), tp.getY(i) + (tp.getY(i) > 0.1 ? r * 0.1 - 0.05 : 0), (r - 0.5) * 0.09); } const tg = t.toNonIndexed(); tg.computeVertexNormals();
    const tissue = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ color: '#fff', roughness: 1, side: THREE.DoubleSide })); tissue.position.set(0, BH - 0.09, BD / 2 - 0.07); tissue.castShadow = true; this.box.add(tissue); this.tissue = tissue;
    this.cards = STORIES.map((s, i) => { const g = new THREE.Group(), front = new THREE.Mesh(new THREE.PlaneGeometry(PW - 0.09, PH - 0.09), new THREE.MeshBasicMaterial({ color: '#ddd', toneMapped: false })), edge = new THREE.Mesh(new THREE.BoxGeometry(PW, PH, 0.006), new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.8 })), back = new THREE.Mesh(new THREE.PlaneGeometry(PW, PH).rotateY(Math.PI), new THREE.MeshBasicMaterial({ color: s.paper, toneMapped: false })); front.position.z = 0.0045; back.position.z = -0.0045; edge.castShadow = true; g.add(edge, front, back); this.box.add(g); return { g, front, x: 0, y: -0.4, r: 0, z: 0 }; });
    this.pair = new THREE.Group(); this.content.add(this.pair); this.dress(engine.store.getState().shoe); this.shoot = 0;
  }
  dress(i) { this.pair.clear(); [[0, 0, 1], [0.3, 0.26, -1]].forEach(([x, z, m]) => { const s = createShoe(i); s.position.set(-x, 0, -z); s.scale.set(0.62, 0.62, 0.62 * m); s.rotation.y = -0.95; this.pair.add(s); }); }
  // ek frame mein ek photo, taaki page na atke
  async photo(i) {
    const S = SETS[i], sc = new THREE.Scene(); sc.background = new THREE.Color(S.bg); sc.environment = this.engine.env; sc.environmentIntensity = 0.6; const l = new THREE.DirectionalLight('#fff3df', 2.6); l.position.set(-2, 3.4, 2); l.castShadow = true; Object.assign(l.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2 }); l.shadow.mapSize.set(1024, 1024); l.shadow.radius = 5; l.shadow.normalBias = 0.02; sc.add(l); sc.fog = new THREE.Fog(S.bg, 3.4, 7);
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(30, 30).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: S.floor, roughness: S.rain ? 0.12 : 0.9, metalness: S.rain ? 0.35 : 0 })); fl.receiveShadow = true; sc.add(fl);
    const shoes = S.shoes.map(([id, x, y, z, ry, rx]) => { const g = new THREE.Group(), s = createShoe(byId(id)); g.add(s); g.position.set(x, y, z); g.rotation.set(rx, 0, 0); s.rotation.y = -ry; sc.add(g); return s; }); await Promise.all(shoes.map((s) => s.userData.ready));
    const drop = (n, geo, mat, f) => { const m = new THREE.InstancedMesh(geo, mat, n), o = new THREE.Object3D(); for (let k = 0; k < n; k++) { f(o, (a) => Math.abs(Math.sin(k * 12.9 + a * 78.2) * 43758.5) % 1); o.updateMatrix(); m.setMatrixAt(k, o.matrix); } sc.add(m); };
    if (S.rain) { drop(130, new THREE.CylinderGeometry(0.0022, 0.0022, 0.2), new THREE.MeshBasicMaterial({ color: '#cfe6f2', transparent: true, opacity: 0.5 }), (o, r) => { o.position.set((r(1) - 0.5) * 4, r(2) * 2, (r(3) - 0.5) * 3); o.rotation.z = 0.12; }); drop(16, new THREE.TorusGeometry(0.1, 0.003, 6, 40).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#8fb4c8' }), (o, r) => { o.position.set((r(1) - 0.5) * 3, 0.004, r(3) * 1.6 - 0.5); o.scale.setScalar(0.4 + r(4)); }); }
    if (S.bubbles) drop(46, new THREE.SphereGeometry(0.06, 20, 16), new THREE.MeshPhysicalMaterial({ color: '#fff', transparent: true, opacity: 0.42, roughness: 0.02, clearcoat: 1 }), (o, r) => { o.position.set((r(1) - 0.5) * 1.7, r(2) * 0.9 * r(6), (r(3) - 0.5) * 1.1); o.scale.setScalar(0.25 + r(4) * 1.1); });
    const cam = new THREE.PerspectiveCamera(32, PW / PH, 0.1, 20); cam.position.set(...S.cam.map((v, k) => S.look[k] + (v - S.look[k]) * 0.76)); cam.lookAt(...S.look); if (this.engine.dead) return;
    const rt = new THREE.WebGLRenderTarget(960, 640, { samples: 4, colorSpace: THREE.SRGBColorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), r = this.engine.r, sm = r.shadowMap.enabled; r.shadowMap.enabled = true; r.setRenderTarget(rt); r.setClearColor(S.bg, 1); r.clear(); r.render(sc, cam); r.setRenderTarget(null); r.shadowMap.enabled = sm;
    this.cards[i].front.material.map = rt.texture; this.cards[i].front.material.color.set('#fff'); this.cards[i].front.material.needsUpdate = true; l.dispose();
  }
  resize(w, h) { const a = w / h; this.tall = a < 0.9; this.H = this.tall ? Math.max(3.2, 1.98 / a) : Math.max(2.5, 4.3 / a); this.frame(this.H, new THREE.Vector3(this.tall ? 0 : 0.1, this.tall ? 0.1 : -0.05, 0), 0.1); this.box.scale.setScalar(this.tall ? 0.6 : 0.88); this.box.position.x = this.tall ? 0 : 0.18; this.pair.position.set(this.tall ? -0.2 : -1.66, -0.78, this.tall ? 1.0 : 0.35); this.pair.visible = !this.tall; }
  changed(s, o) {
    if (s.shoe !== o.shoe) this.dress(s.shoe);
    if (s.back !== o.back) { const T = calm() ? 0.01 : 1, D = document.getElementById('story-card'); if (D) D.style.opacity = 0; gsap.killTweensOf(this, 'lift,turn'); if (s.back) gsap.timeline().to(this, { lift: 1, duration: 1.0 * T, ease: 'power2.inOut' }).to(this, { turn: s.back === 'photo' ? 0 : 1, duration: 0.7 * T, ease: 'power2.inOut' }, 0.45 * T).call(() => this.lay()); else gsap.timeline().to(this, { turn: 0, duration: 0.6 * T, ease: 'power2.inOut' }).to(this, { lift: 0, duration: 0.8 * T, ease: 'power2.inOut' }, 0.2 * T); }
  }
  // Asli text ko 3D kaagaz ke theek upar bichhata hai
  lay() { const s = this.engine.store.getState(), D = document.getElementById('story-card'); if (!D || !s.back || s.back === 'photo') return; const g = this.cards[this.i].g; g.updateWorldMatrix(true, false); const a = this.engine.project(this, new THREE.Vector3(PW / 2, PH / 2, 0).applyMatrix4(g.matrixWorld)), b = this.engine.project(this, new THREE.Vector3(-PW / 2, -PH / 2, 0).applyMatrix4(g.matrixWorld)); Object.assign(D.style, { left: a.x + 'px', top: a.y + 'px', width: b.x - a.x + 'px', height: b.y - a.y + 'px', opacity: 1 }); }
  key(d) { const s = this.engine.store.getState(); if (!s.back) this.engine.goTo(6, (clamp(this.i + d, 0, N - 1) + 0.5) / N); }
  drag(p) { this.sw = (this.sw ?? 0) + p.dx; }
  up(p) { if (!p.tap && Math.abs(p.dx) > 45 && Math.abs(p.dx) > Math.abs(p.dy)) this.key(p.dx < 0 ? 1 : -1); else if (p.tap && !this.engine.store.getState().back && Math.abs(p.x) < 0.5 && p.y > -0.2) this.engine.store.setState({ back: true }); }
  update(dt, q, hold) {
    const s = this.engine.store.getState(); if (this.shoot < N) { const i = this.shoot++; this.photo(i); }
    const i = clamp(Math.floor(hold * N), 0, N - 1); if (i !== this.i && !s.back) { this.i = i; this.flip_ = 1; } if (s.story !== this.i) this.engine.store.setState({ story: this.i });
    this.color.set(STORIES[this.i].box); this.card.color.lerp(this.color, 1 - Math.exp(-dt * 6));
    if (this.flip_) { this.flip_ = Math.max(0, this.flip_ - dt * 2.6); if (this.flip_ < 0.5) this.sign.material.map = this.signs[this.i]; this.sign.rotation.x = (this.flip_ > 0.5 ? 1 - this.flip_ : -this.flip_) * Math.PI; this.sign.scale.y = 1; }
    this.lidOpen = damp(this.lidOpen, q < 0.22 ? 1 : 0, 3.2, dt); const o = smooth(this.lidOpen); this.lid.position.set(o * (BW / 2 + 0.42), BH - 0.1 + Math.sin(o * Math.PI) * 0.9 - o * 0.02, -o * 0.38); this.lid.rotation.set(0, o * 0.25, -o * 1.83); this.tissue.scale.y = 0.3 + 0.7 * o;
    this.cards.forEach((c, k) => {
      const d = k - this.i, ad = Math.abs(d), rise = smooth((this.lidOpen - 0.35 - ad * 0.05) / 0.4), to = { x: Math.sign(d) * Math.pow(ad, 0.8) * 0.52, y: BH + 0.36 - Math.min(ad, 4) * 0.13 - (ad ? 0.02 : 0) + (ad ? 0 : 0.13), r: -Math.sign(d) * Math.min(ad, 4) * 0.1, z: 0.12 - ad * 0.06 };
      for (const p of ['x', 'y', 'r', 'z']) c[p] = damp(c[p], to[p], 7, dt); const mine = k === this.i, L = mine ? this.lift : 0, up = smooth(L / 0.45), out = smooth((L - 0.35) / 0.65), bs = this.box.scale.x;
      const z = 1.25 / bs, dist = this.camera.position.z - z * bs, fit = Math.min((2 * dist * TAN * 0.72) / PH, (2 * dist * TAN * this.engine.aspect * (this.tall ? 0.92 : 0.61)) / PW) / bs, look = this.camera.position.y - (dist * Math.tan(0.1));
      c.g.position.set(c.x * (1 - out) + ((this.tall ? 0 : 0.1 - 0.18) / bs) * out, (c.y - (1 - rise) * 0.95) * (1 - out) + (up - out) * 0.5 + ((look + 0.78 + 0.02) / bs) * out, c.z * (1 - out) + z * out); c.g.rotation.set(-0.1 * out, mine ? smooth(this.turn) * Math.PI : 0, c.r * (1 - out)); c.g.scale.setScalar(1 + (fit - 1) * out);
    });
  }
}
