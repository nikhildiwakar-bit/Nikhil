import * as THREE from 'three';
import gsap from 'gsap';
import SHOES from '@/lib/shoes';
import { Room, Spring, calm, canvasTexture, clamp, lerp, smooth } from '../util';
import { createShoe } from '../shoe';
import { createWord } from '../letters';

const STEPS = 11;
// Joote ka geela nishaan, beech mein chidiya ka pair
const printTexture = () => canvasTexture(256, 100, (c) => {
  c.fillStyle = '#fff'; c.beginPath(); c.ellipse(48, 50, 40, 30, 0, 0, 7); c.ellipse(188, 50, 60, 38, 0, 0, 7); c.fill();
  c.globalCompositeOperation = 'destination-out'; c.lineWidth = 5; for (let x = 0; x < 256; x += 17) { c.beginPath(); for (let y = 0; y <= 100; y += 12) c.lineTo(x + ((y / 12) % 2) * 9, y); c.stroke(); }
  c.globalCompositeOperation = 'source-over'; c.strokeStyle = '#fff'; c.lineWidth = 5; c.lineCap = 'round'; [[126, 50], [120, 34], [120, 66]].forEach(([x, y]) => { c.beginPath(); c.moveTo(94, 50); c.lineTo(x, y); c.stroke(); });
});

export default class Walk extends Room {
  constructor(engine) {
    super(engine, { floor: 0 }); this.step = 0; this.t = 0; this.idle = 0; this.jump = new Spring(0, 90, 9); this.map = printTexture(); this.prints = [];
    this.pair = new THREE.Group(); this.content.add(this.pair); this.dress(engine.store.getState().shoe);
  }
  resize(w, h) {
    const a = w / h, up = a < 0.9; this.tall = up; this.span = up ? 1.7 : 3.9; this.size = up ? 0.62 : 0.95;
    this.frame(up ? Math.max(2.9, 1.95 / a) : Math.max(2.5, 4.35 / a), new THREE.Vector3(0, up ? 0.45 : 0.42, 0), 0.2); this.letters();
  }
  letters() {
    if (this.words) this.content.remove(...this.words); const col = SHOES[this.engine.store.getState().shoe].main, o = { color: '#e9e6e3', paint: col, depth: 0.2 };
    if (this.tall) { this.words = ['WALK', 'IT OFF'].map((t, i) => { const w = createWord(t, { ...o, height: 0.72, width: 1.75, maxStretch: 1.6 }); w.position.set(0, i ? 0 : 0.8, -0.75); return w; }); }
    else { const w = createWord('WALK IT OFF', { ...o, height: 1.05, width: 4, maxStretch: 1.35 }); w.position.z = -0.8; this.words = [w]; }
    this.content.add(...this.words); this.list = this.words.flatMap((w) => w.userData.list.map((l) => ({ ...l, x: l.foot.position.x, rock: new Spring(0, 130, 7), paint: -0.1 })));
  }
  dress(i) {
    this.pair.clear(); this.feet = [1, -1].map((side, k) => { const g = new THREE.Group(), s = createShoe(i); s.scale.z = side; g.add(s); g.position.z = side * 0.2; this.pair.add(g); return { g, s, at: k ? -1 : 0, from: 0, to: 0, side }; });
    this.color = SHOES[i].main;
  }
  changed(s, o) { if (s.shoe !== o.shoe) { this.dress(s.shoe); this.letters(); this.prints.forEach((p) => this.content.remove(p)); this.prints = []; this.step = 0; this.t = 0; } }
  x(n) { return (n / STEPS - 0.5) * this.span * 1.12; }
  up(p) { if (p.tap) { this.jump.speed = 3.2; } }
  stamp(foot) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.95 * this.size, 0.36 * this.size).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.map, color: this.color, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false }));
    m.position.set(foot.g.position.x, 0.003, foot.g.position.z); m.scale.z = foot.side; this.content.add(m); this.prints.push(m); if (this.prints.length > 12) this.content.remove(this.prints.shift());
    this.list.forEach((l) => { if (Math.abs(l.x - m.position.x) < 0.7) l.rock.speed += 0.55 * Math.sign(l.x - m.position.x || 1); });
  }
  // Scroll batata hai kitni door jana hai; par chalna hamesha poore kadmon mein, apni raftaar se.
  update(dt, q, hold, time) {
    const goal = Math.round(hold * STEPS), dir = Math.sign(goal - this.step), behind = Math.abs(goal - this.step);
    if (!this.moving && dir) { this.moving = dir; this.t = 0; this.which = dir > 0 ? this.step % 2 : (this.step + 1) % 2; }
    if (this.moving) {
      this.t += dt * (calm() ? 30 : behind > 4 ? 4.6 : behind > 1 ? 2.9 : 1.9); this.idle = 0;
      if (this.t >= 1) { const f = this.feet[this.which]; this.step += this.moving; this.stamp(f); this.moving = 0; this.t = 0; }
    } else this.idle += dt;
    const jump = Math.max(0, this.jump.step(dt));
    this.feet.forEach((f, k) => {
      const last = (n) => (n % 2 === (k + 1) % 2 ? n : n - 1); // is pair ka aakhri kadam
      let x = last(this.step), bend = 0, pitch = 0, y = 0;
      if (this.moving && this.which === k) {
        const t = this.moving > 0 ? this.t : 1 - this.t, a = this.moving > 0 ? last(this.step) : last(this.step) - 2, sw = smooth((t - 0.28) / 0.52); x = lerp(a, a + 2, sw);
        bend = 0.62 * smooth(t / 0.3) * (1 - smooth((t - 0.34) / 0.22)); pitch = 0.3 * smooth((t - 0.5) / 0.22) * (1 - smooth((t - 0.8) / 0.2)) - 0.35 * smooth((t - 0.24) / 0.1) * (1 - smooth((t - 0.36) / 0.2)); y = 0.17 * Math.sin(Math.PI * clamp((t - 0.24) / 0.6));
      } else if (this.idle > 1.6 && k === 0) pitch = 0.13 * Math.max(0, Math.sin(time * 6)) * (Math.sin(time * 0.9) > 0 ? 1 : 0);
      const s = this.size; f.g.scale.setScalar(s); f.g.position.x = this.x(x); f.g.position.z = 0.02 + f.side * 0.27 * s + 0.25;
      f.s.rotation.z = pitch; f.s.position.x = pitch > 0 ? -0.42 * (1 - Math.cos(pitch)) : 0; f.s.position.y = y + jump * 0.55 + (pitch > 0 ? Math.sin(pitch) * 0.42 : Math.abs(Math.sin(pitch)) * 0.3);
      if (f.s.userData.u) f.s.userData.u.uBend.value = -bend;
    });
    const mid = this.x(this.step) + 0.18, end = hold > 0.985 && this.step >= STEPS;
    this.list.forEach((l) => { const on = end || l.x < mid; l.paint = clamp(l.paint + (on ? dt * 1.7 : -dt * 2.2), -0.1, 1.15); l.u.uPaint.value = l.paint; l.foot.rotation.z = l.rock.step(dt) * 0.5; });
  }
}
