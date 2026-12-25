import * as THREE from 'three';
import SHOES from '@/lib/shoes';
import { Room, clamp } from '../util';
import { createShoe, loadModel } from '../shoe';
import { createWord } from '../letters';

const S = 0.62; // dher ke jooton ka size
export default class Nest extends Room {
  constructor(engine) { super(engine, { floor: -0.8, veil: 0.82 }); this.shoes = []; this.queue_ = []; this.physics = this.load(); }
  resize(w, h) {
    const a = w / h, up = a < 0.9; this.wide = up ? 1.0 : 1.9; this.frame(up ? Math.max(3.5, 2.15 / a) : Math.max(2.6, 4.6 / a), new THREE.Vector3(0, up ? 0.15 : 0.02, 0), 0.16);
    if (this.word) this.content.remove(this.word); this.word = createWord('D COMPANY', { height: up ? 0.8 : 1.15, width: up ? 1.9 : 3.7, maxStretch: 1.45, color: '#c4121f', depth: 0.22 }); this.word.position.set(0, -0.8, -0.35); this.content.add(this.word); if (this.world) this.solids();
  }
  async load() {
    const R = (this.R = (await import('@dimforge/rapier3d-compat')).default ?? (await import('@dimforge/rapier3d-compat'))); await R.init();
    this.hulls = {}; await Promise.all([...new Set(SHOES.map((s) => s.model))].map(async (m) => { const { geometry } = await loadModel(m, true), p = geometry.attributes.position, out = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { out[i * 3] = p.getX(i) * S; out[i * 3 + 1] = (p.getY(i) - 0.2) * S; out[i * 3 + 2] = p.getZ(i) * S; } this.hulls[m] = out; }));
    if (this.engine.dead) return; this.world = new R.World({ x: 0, y: -7.5, z: 0 }); this.acc = 0; this.solids();
  }
  // Akshar aur deewarein bhi thos hain
  solids() {
    const { R, world } = this; this.fixed?.forEach((c) => world.removeCollider(c, false)); const add = (hx, hy, hz, x, y, z) => world.createCollider(R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(0.9)), W = this.wide;
    this.fixed = [add(9, 0.5, 9, 0, -1.3, 0), add(0.2, 6, 6, W + 0.3, 3, 0), add(0.2, 6, 6, -W - 0.3, 3, 0), add(9, 6, 0.2, 0, 3, 1.35), add(9, 6, 0.2, 0, 3, -1.0), ...this.word.userData.list.map((l) => add(l.w * 0.46, this.word.userData.height / 2, 0.11, l.foot.position.x, -0.8 + this.word.userData.height / 2, -0.35))];
  }
  drop(i) {
    if (!this.world) return; const { R } = this, r = Math.random, m = SHOES[i].model, body = this.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation((r() - 0.5) * this.wide * 1.7, 2 + r() * 0.5, 0.15 + r() * 0.5).setRotation(new THREE.Quaternion().random()).setAngvel({ x: r() * 4 - 2, y: r() * 4 - 2, z: r() * 4 - 2 }).setAngularDamping(0.5).setCcdEnabled(true));
    this.world.createCollider(R.ColliderDesc.convexHull(this.hulls[m]).setDensity(1).setFriction(0.8).setRestitution(0.18), body); const g = new THREE.Group(), shoe = createShoe(i, { lite: true }); shoe.scale.setScalar(S); shoe.position.y = -0.2 * S; g.add(shoe); this.content.add(g); this.shoes.push({ body, g }); if (this.shoes.length > 34) { const o = this.shoes.shift(); this.world.removeRigidBody(o.body); this.content.remove(o.g); }
  }
  another() { this.drop(Math.floor(Math.random() * SHOES.length)); }
  ray(p) { const c = new THREE.Raycaster(); c.setFromCamera(new THREE.Vector2(p.x, p.y), this.camera); return c.ray; }
  down(p) { if (!this.world) return; const r = this.ray(p), hit = this.world.castRay(new this.R.Ray(r.origin, r.direction), 30, true, undefined, undefined, undefined, undefined, (c) => c.parent()?.isDynamic() ?? false); if (hit) { const b = hit.collider.parent(); this.grab = { b, d: hit.timeOfImpact ?? hit.toi, to: null }; const at = r.at(this.grab.d, new THREE.Vector3()), t = b.translation(); this.grab.off = new THREE.Vector3(t.x, t.y, t.z).sub(at); this.grab.to = new THREE.Vector3(t.x, t.y, t.z); b.wakeUp(); } }
  drag(p) { if (this.grab) { this.grab.to = this.ray(p).at(this.grab.d, new THREE.Vector3()).add(this.grab.off); this.grab.to.y = Math.max(-0.65, this.grab.to.y); } }
  up(p) {
    if (p.tap && this.world) { const r = this.ray(p), t = (-0.8 - r.origin.y) / r.direction.y, at = r.at(clamp(t, 0, 30), new THREE.Vector3()); this.shoes.forEach(({ body }) => { const b = body.translation(), d = Math.hypot(b.x - at.x, b.z - at.z), k = clamp(1.3 - d) * body.mass(); if (k > 0) { body.applyImpulse({ x: (b.x - at.x) * k * 1.2, y: k * 3.4, z: 0 }, true); body.applyTorqueImpulse({ x: k * 0.05, y: 0, z: (Math.random() - 0.5) * k * 0.2 }, true); } }); } this.grab = null;
  }
  update(dt, q) {
    if (!this.world) return; if (q < 0.45 && !this.begun) { this.begun = true; this.queue_ = [...SHOES.keys(), ...SHOES.keys()].sort(() => Math.random() - 0.5); if (this.wide < 1.5) this.queue_.length = 14; this.wait = 0; }
    this.wait -= dt; if (this.queue_.length && this.wait < 0) { this.drop(this.queue_.pop()); this.wait = 0.09; }
    this.acc = Math.min(this.acc + dt, 0.07); while (this.acc > 1 / 60) {
      if (this.grab) { const { b, to } = this.grab, t = b.translation(); b.setLinvel({ x: clamp((to.x - t.x) * 14, -9, 9), y: clamp((to.y - t.y) * 14, -9, 9), z: clamp((to.z - t.z) * 14, -9, 9) }, true); }
      if (this.grab || this.shoes.some((s) => !s.body.isSleeping())) this.world.step(); this.acc -= 1 / 60;
    }
    this.shoes.forEach(({ body, g }) => { const t = body.translation(), r = body.rotation(); g.position.set(t.x, t.y, t.z); g.quaternion.set(r.x, r.y, r.z, r.w); });
  }
  destroy() { this.world?.free(); this.world = null; }
}
