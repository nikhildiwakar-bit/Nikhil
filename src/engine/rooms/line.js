import * as THREE from 'three';
import gsap from 'gsap';
import SHOES from '@/lib/shoes';
import { Room, Spring, calm, clamp, damp, dispose, lerp, wrap } from '../util';
import { createShoe } from '../shoe';
import { createPlate } from '../plate';
import { createWord } from '../letters';

// Rail ke thikane, u = saamne se kitni door (-5..5)
const RAIL = [[-5.2, 0.6, -3.6], [-3.9, 0.36, -2.9], [-3.0, 0.14, -2.2], [-2.25, 0, -1.5], [-1.38, -0.05, -0.72], [0, 0, 0], [1.42, 0.18, -0.72], [2.25, 0.52, -1.3], [3.05, 0.95, -1.9], [3.9, 1.45, -2.5], [5.2, 2.1, -3.2]].map((p) => new THREE.Vector3(...p));
const curve = new THREE.CatmullRomCurve3(RAIL), N = SHOES.length;

export default class Line extends Room {
  constructor(engine) {
    super(engine, { floor: -0.34, veil: 0.8 }); this.pos = engine.store.getState().shoe; this.to = this.pos; this.v = 0; this.bumps = SHOES.map(() => new Spring(0, 160, 9));
    const rail = new THREE.Mesh(new THREE.TubeGeometry(curve, 90, 0.022, 8), new THREE.MeshStandardMaterial({ color: '#101216', roughness: 0.2, metalness: 0.6 })); rail.position.y = -0.1; rail.castShadow = true; this.content.add(rail);
    this.items = SHOES.map((s, i) => {
      const g = new THREE.Group(), plate = createPlate(0.62, 0.1, s.plate, s, s.id === 'magpie' || s.id === 'raven' ? '#f6f3ee' : '#fffdf8', 5), shoe = createShoe(i, { lite: Math.abs(wrap(i - this.pos, N)) > 0 });
      shoe.rotation.y = -0.16; g.add(plate, shoe); this.content.add(g); return { g, plate, shoe, full: i === this.pos };
    });
    this.glow = new THREE.PointLight(SHOES[this.pos].letters, 5, 7); this.glow.position.set(0, 1, -1.6); this.content.add(this.glow);
    // kuch pankh jo rail ke saath udte hain
    const f = new THREE.Shape(); f.moveTo(0, -0.07); f.quadraticCurveTo(0.03, 0, 0, 0.08); f.quadraticCurveTo(-0.022, 0, 0, -0.07);
    this.feathers = Array.from({ length: 9 }, (_, i) => { const m = new THREE.Mesh(new THREE.ShapeGeometry(f), new THREE.MeshStandardMaterial({ color: '#b01726', side: THREE.DoubleSide })); m.position.set((i / 8 - 0.5) * 4, 0.1 + (i % 3) * 0.45, -0.9 + (i % 4) * 0.35); m.userData = { a: i * 1.7, vx: 0 }; m.castShadow = true; this.content.add(m); return m; });
    this.words = []; this.name(this.pos);
  }
  resize(w, h) {
    const a = w / h; this.tall = a < 0.9; this.wide = this.tall ? 1.52 : 3.4;
    this.frame(this.tall ? Math.max(2.5, 1.5 / a) : Math.max(1.78, 3.1 / a), new THREE.Vector3(0, this.tall ? 0.2 : 0.26, 0), 0.2);
    if (this.word) this.name(this.front, true);
  }
  dock() { return this.items[this.front].shoe; }
  get front() { return ((Math.round(this.to) % N) + N) % N; }
  // Purana naam domino ki tarah girta hai, naya akshar-akshar khada hota hai.
  name(i, quick) {
    const old = this.word, T = calm() || quick ? 0 : 1;
    if (old) { old.userData.list.forEach((l, k) => gsap.to(l.foot.rotation, { x: -Math.PI / 2, z: 0.1, duration: 0.42 * T, delay: k * 0.05 * T, ease: 'power2.in', overwrite: true })); gsap.to(old.position, { y: '-=0.3', duration: 0.3 * T, delay: 0.75 * T, onComplete: () => { this.content.remove(old); old.userData.list.forEach((l) => l.mat.dispose()); } }); }
    const s = SHOES[i], w = (this.word = createWord(s.name.toUpperCase(), { height: this.tall ? 1.15 : 1.22, width: this.wide ?? 3.35, maxStretch: 1.45, color: s.letters, depth: 0.14 })); w.position.set(0, -0.34, -1.25); this.content.add(w);
    if (T) w.userData.list.forEach((l, k) => gsap.fromTo(l.foot.rotation, { x: Math.PI / 2 }, { x: 0, duration: 0.7, delay: 0.3 + k * 0.06, ease: 'back.out(1.6)', overwrite: true }));
    this.glow.color.set(s.letters);
  }
  changed(s, o) {
    if (s.shoe === o.shoe) return;
    const d = wrap(s.shoe - (((this.to % N) + N) % N), N); this.to = Math.round(this.to + d);
    if (this.engine.p < 1.2 || this.engine.p > 2.8) { this.pos = this.to; this.name(s.shoe, true); } else { this.name(s.shoe); this.hop(s.shoe); }
    this.full(s.shoe);
  }
  full(i) { // saamne wale ke liye poora detail wala model
    const it = this.items[i]; if (it.full) return; it.full = true; const n = createShoe(i);
    n.userData.ready.then(() => { it.shoe.clear(); while (n.children.length) it.shoe.add(n.children[0]); it.shoe.userData.u = n.userData.u; });
  }
  hop(i) {
    const s = this.items[i].shoe, D = calm() ? 0.01 : 0.85; gsap.killTweensOf([s.position, s.rotation]);
    gsap.timeline().to(s.position, { y: 0.42, duration: D * 0.5, ease: 'power2.out' }).to(s.position, { y: 0, duration: D * 0.42, ease: 'power2.in' })
      .call(() => this.items.forEach((it, k) => { const u = Math.abs(wrap(k - this.to, N)); if (u < 5) gsap.delayedCall(u * 0.07, () => { this.bumps[k].speed += (u ? 1.3 : -1.7) / (1 + u * 0.4); }); }));
    gsap.fromTo(s.rotation, { y: -0.16 - Math.PI * 2 }, { y: -0.16, duration: D, ease: 'power1.inOut' });
  }
  packed() { const s = this.items[this.front].shoe; gsap.fromTo(s.scale, { x: 0.01, y: 0.01, z: 0.01 }, { x: 1, y: 1, z: 1, duration: 0.7, ease: 'back.out(1.7)' }); }
  key(d) { const s = this.engine.store.getState(); s.choose(s.shoe + d, d); }
  drag(p) { this.dragging = true; this.moved = (this.moved ?? 0) + p.dx; this.pos -= p.dx * (this.tall ? 0.8 : 1.35); this.v = -p.dx; }
  release(n) { const s = this.engine.store.getState(), i = ((Math.round(n) % N) + N) % N; if (i === s.shoe) this.to = Math.round(n); else { this.to = Math.round(n) - wrap(i - s.shoe, N); this.engine.store.setState({ shoe: i, dir: 1 }); this.to = Math.round(n); } }
  up(p) {
    if (p.tap) { let best = 0.22, hit = null; this.items.forEach((it, i) => { if (!it.g.visible) return; const q = new THREE.Vector3(0, 0.2, 0).applyMatrix4(it.g.matrixWorld).project(this.camera), d = Math.hypot((q.x - p.x) * this.engine.aspect, q.y - p.y); if (d < best) { best = d; hit = i; } }); if (hit !== null) this.engine.store.getState().choose(hit); }
    else if (this.dragging) this.release(this.pos + this.v * 6);
    this.dragging = false; this.v = 0;
  }
  dial(d) { this.pos += d; clearTimeout(this.dt_); this.dragging = true; this.dt_ = setTimeout(() => { this.dragging = false; this.release(this.pos); }, 160); }
  update(dt, q, hold, time) {
    const was = this.pos; if (!this.dragging) this.pos = damp(this.pos, this.to, 5.5, dt); const slide = clamp((this.pos - was) / Math.max(dt, 0.001), -6, 6);
    const flying = this.engine.flying && this.engine.f > 1, packing = this.engine.packing.on;
    this.items.forEach((it, i) => {
      const u = wrap(i - this.pos, N), on = Math.abs(u) < 4.9; it.g.visible = on; if (!on) return;
      curve.getPoint(clamp((u + 5) / 10), it.g.position); const near = clamp(1 - Math.abs(u)); it.g.position.y += this.bumps[i].step(dt);
      it.g.scale.setScalar(lerp(0.62, 1, near)); it.plate.rotation.y += dt * 0.1; it.shoe.visible = !((flying || packing) && i === this.front);
    });
    this.feathers.forEach((f) => { const d = f.userData; d.vx = damp(d.vx, -slide * 0.5, 2, dt); f.position.x = wrap(f.position.x + (d.vx + 0.02) * dt, 5); f.position.y += Math.sin(time + d.a) * dt * 0.05; f.rotation.set(time * 0.4 + d.a, d.vx * 2 + d.a, Math.sin(time * 0.7 + d.a)); });
    this.engine.dial?.(this.pos);
  }
}
