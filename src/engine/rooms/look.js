import * as THREE from 'three';
import SHOES from '@/lib/shoes';
import { Room, clamp, damp, dispose } from '../util';
import { createPlate } from '../plate';

const v = new THREE.Vector3();
// Joota paanch paraton mein khula latka hai; har scroll par ek parat aage aati hai.
export default class Look extends Room {
  constructor(engine) {
    super(engine, { floor: -0.24 });
    this.stand = new THREE.Group(); this.stand.position.y = 0.02; this.stand.rotation.y = -0.1; this.content.add(this.stand);
    this.paint(engine.store.getState().shoe);
  }
  paint(i) {
    if (this.plates) { this.content.remove(this.plates); dispose(this.plates); }
    const s = SHOES[i], g = (this.plates = new THREE.Group()), big = createPlate(1.22, 0.12, s.plate), small = createPlate(0.66, 0.1, '#f3ece6', s, '#17120f', 5);
    big.position.y = -0.09; small.rotation.y = 0.2; g.add(big, small);
    const n = 96, ticks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 0.004, 0.006), new THREE.MeshStandardMaterial({ color: new THREE.Color(s.plate).multiplyScalar(0.3) }), n), m = new THREE.Matrix4();
    for (let k = 0; k < n; k++) { m.makeRotationY((k / n) * Math.PI * 2).multiply(new THREE.Matrix4().makeTranslation(1.12, -0.088, 0)); ticks.setMatrixAt(k, m); } g.add(ticks);
    this.content.add(g); this.ticks = ticks;
  }
  changed(s, o) { if (s.shoe !== o.shoe) this.paint(s.shoe); }
  packed() { this.pop = 0; }
  takeHero(h) { this.stand.add(h.group); h.group.position.set(0, 0, 0); h.group.quaternion.identity(); h.group.scale.setScalar(1); if (h.u) h.u.uRim.value.set(0, 0, 0); }
  dock() { return this.stand; }
  resize(w, h) {
    const a = w / h; this.tall = a < 0.9;
    if (this.tall) this.frame(Math.max(2.9, 2.2 / a), new THREE.Vector3(0, 0.38, 0), 0.2); else this.frame(Math.max(2.65, 3.9 / a), new THREE.Vector3(0, 0.57, 0), 0.21);
  }
  key(d) { const e = this.engine; e.goTo(1, clamp((Math.round(this.step ?? 0) + d) / 5.4, 0, 1)); }
  drag(p) { this.stand.rotation.y += p.dx * 1.6; }
  update(dt, q, hold, time) {
    const e = this.engine, H = e.hero, s = e.store.getState(), docked = !e.flying && e.f >= 1 && e.f < 1.5; this.step = hold * 5.4;
    const active = docked && !s.shut && hold > 0.02 ? Math.min(4, Math.floor(hold * 5.4 - 0.1)) : -1;
    if (s.layer !== active && Math.abs(q) < 0.5) e.store.setState({ layer: active });
    this.stand.rotation.y = damp(this.stand.rotation.y, -0.1, 1.5, dt); this.pop = damp(this.pop ?? 1, 1, 6, dt); this.stand.scale.setScalar(Math.max(0.001, this.pop));
    this.plates.children[1].rotation.y += dt * 0.12;
    if (H.group.parent === this.stand) {
      H.group.visible = !e.packing.on && docked;
      H.open = damp(H.open, s.shut ? 0 : 1, 6, dt); if (H.open < 0.004) H.open = 0;
      H.active = H.active.map((x, i) => damp(x, i === active ? 1 : 0, 7, dt)); H.pose();
    } else H.group.visible = !e.packing.on;
    this.arrows(H, docked && H.open > 0.6 && !e.packing.on && Math.abs(q) < 0.02, active);
  }
  // Naam se parat tak teer: HTML ki jagah aur 3D ki jagah ko jodta hai.
  arrows(H, show, active) {
    const svg = document.getElementById('look-arrows'); if (!svg) return; svg.style.opacity = show ? 1 : 0; if (!show || !H.parts.length) return;
    const names = [...document.querySelectorAll(this.tall ? '[data-layer-tab]' : '[data-layer]')], base = svg.getBoundingClientRect(), MID = [0.25, 0.2, 0.09, 0.09, 0.05], bird = document.getElementById('look-bird');
    H.parts.forEach((part, i) => {
      const path = svg.children[i], left = i % 2 === 0, b = names[i]?.getBoundingClientRect(); if (!path || !b) return;
      const on = active < 0 ? !this.tall : active === i; path.style.opacity = on ? 1 : this.tall ? 0 : 0.16;
      part.updateWorldMatrix(true, false);
      if (this.tall) { const t = this.engine.project(this, v.set(0, 0.02, 0.12).applyMatrix4(part.matrixWorld)), x = b.left + b.width / 2 - base.left, y = b.top - base.top - 6; path.setAttribute('d', `M${x} ${y} C${x} ${y - 70} ${t.x} ${t.y + 90} ${t.x} ${t.y + 12}`); return; }
      const t = this.engine.project(this, v.set(left ? -0.5 : 0.49, MID[i] + (i === 3 ? 0 : 0.03), 0).applyMatrix4(part.matrixWorld)), y = b.bottom - base.top + 4, x0 = left ? b.left - base.left : b.right - base.left, x1 = left ? x0 + this.engine.w * 0.17 : x0 - this.engine.w * 0.17, tx = t.x + (left ? -14 : 14), c = (tx - x1) * 0.5;
      path.setAttribute('d', `M${x0} ${y} L${x1} ${y} C${x1 + c} ${y} ${tx - c} ${t.y} ${tx} ${t.y}`);
      if (active === i) { bird.style.transform = `translate(${x1}px,${y}px) scaleX(${left ? 1 : -1})`; }
    });
    bird.style.opacity = active >= 0 && !this.tall ? 1 : 0;
  }
}
