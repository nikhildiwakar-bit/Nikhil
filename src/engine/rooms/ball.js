import * as THREE from 'three';
import gsap from 'gsap';
import SHOES, { FILTERS } from '@/lib/shoes';
import { Room, calm, clamp, damp, lerp, smooth, wrap } from '../util';
import { createShoe, loadModel, shoeMaterial } from '../shoe';

const COLS = 18, ROWS = 9, R = 2.05, GX = 1.16, GY = 0.92;
const m4 = new THREE.Matrix4(), quat = new THREE.Quaternion(), eul = new THREE.Euler(), pos = new THREE.Vector3(), scl = new THREE.Vector3();

// Poori dukaan ek gend par. k = 0 gend, k = 1 seedhi deewar jiska koi ant nahi.
export default class Ball extends Room {
  constructor(engine) {
    super(engine, { mirror: false, bg: '#f1f4f0' }); this.lamp.castShadow = false; this.k = 0; this.sx = 0; this.sy = 0; this.vx = 0.0; this.vy = 0; this.cells = []; this.mix = 1; this.fade = 0; this.camera.position.z = 8;
    this.meshes = SHOES.map(() => null);
    SHOES.forEach((s, i) => loadModel(s.model, true).then(({ geometry, material }) => { const mesh = new THREE.InstancedMesh(geometry, shoeMaterial(material), COLS * ROWS); mesh.frustumCulled = false; mesh.count = 0; this.content.add(mesh); this.meshes[i] = mesh; }));
    this.fill('everything');
    // naksha jaisi patli lakeerein peeche
    const lines = new THREE.Mesh(new THREE.PlaneGeometry(40, 24), new THREE.ShaderMaterial({ depthWrite: false, uniforms: { t: (this.t = { value: 0 }), o: (this.o = { value: new THREE.Vector2() }) }, vertexShader: 'varying vec2 p;void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 p;uniform float t;uniform vec2 o;float h(vec2 q){return fract(sin(dot(q,vec2(12.98,78.2)))*43758.5);}float n(vec2 q){vec2 i=floor(q),f=fract(q);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      void main(){float v=(n(p*.32+o)+.4*n(p*.7+o*1.5+t*.02))*4.5;float w=fwidth(v);float l=1.-smoothstep(w*.4,w*1.5,abs(fract(v)-.5));gl_FragColor=vec4(mix(vec3(.945,.957,.941),vec3(.86,.875,.86),l),1.);}` }));
    lines.position.z = -5; lines.renderOrder = -5; this.scene.add(lines);
  }
  fill(f) { const list = SHOES.map((s, i) => i).filter((i) => FILTERS[f].test(SHOES[i])); this.cells = Array.from({ length: COLS * ROWS }, (_, c) => { const r = Math.floor(c / COLS), x = c % COLS; return list[(x + r * 5) % list.length]; }); }
  resize(w, h) { this.a = w / h; this.tall = this.a < 0.9; const H = this.tall ? Math.max(5.6, 4.7 / this.a) : Math.max(6.3, 5 / this.a); this.far = H / 2 / 0.268 + (this.tall ? 0 : 0); }
  changed(s, o) {
    if (s.filter !== o.filter) { gsap.killTweensOf(this); gsap.to(this, { mix: 0, duration: calm() ? 0 : 0.45, ease: 'power2.in', onComplete: () => { this.fill(s.filter); gsap.to(this, { mix: 1, duration: calm() ? 0 : 0.8, ease: 'power3.out' }); } }); }
    if (s.picked !== o.picked) this.pick(s.picked, o.picked);
  }
  pick(i, was) {
    if (this.guest) { const g = this.guest; this.guest = null; const T = calm() ? 0 : 0.55; gsap.to(g.scale, { x: 0.01, y: 0.01, z: 0.01, duration: T, onComplete: () => this.scene.remove(g) }); gsap.to(g.position, { x: this.from?.x ?? 0, y: this.from?.y ?? 0, z: this.from?.z ?? 0, duration: T }); }
    if (i === null) return; const g = (this.guest = createShoe(i, { shadow: false })), at = this.from ?? new THREE.Vector3(0, 0, R), D = calm() ? 0 : 1; g.position.copy(at); g.scale.setScalar(0.5); this.scene.add(g);
    const z = this.camera.position.z - 5, s = Math.min(1.55, this.a * 2.1); gsap.to(g.position, { x: 0, y: this.tall ? 0 : -0.3, z, duration: D, ease: 'power3.inOut' }); gsap.to(g.scale, { x: s, y: s, z: s, duration: D, ease: 'power3.inOut' }); gsap.fromTo(g.rotation, { y: 0 }, { y: Math.PI * 2 - 0.35, duration: D * 1.2, ease: 'power3.inOut' });
  }
  packed() { if (this.guest) gsap.fromTo(this.guest.scale, { x: 0.01, y: 0.01, z: 0.01 }, { x: 1.4, y: 1.4, z: 1.4, duration: 0.6, ease: 'back.out(1.6)' }); }
  dock() { if (this.guest) return this.guest; this.spot ??= new THREE.Group(); this.spot.position.set(0, -0.25, 3); if (!this.spot.parent) this.scene.add(this.spot); return this.spot; }
  drag(p) { this.held = true; if (this.guest) { this.guest.rotation.y += p.dx * 2.4; return; } const g = lerp(0.75, 0.42, this.k); this.vx = p.dx * this.a * g; this.vy = p.touch && this.k < 0.5 ? 0 : p.dy * g; this.sx += this.vx; this.sy += this.vy; }
  up(p) {
    this.held = false; if (!p.tap) return; const st = this.engine.store.getState(); if (st.picked !== null) return st.set({ picked: null });
    let best = 0.2, hit = -1; for (let c = 0; c < this.cells.length; c++) { this.cell(c); if (pos.z < lerp(0.4, -9, this.k)) continue; const q = pos.clone().setY(pos.y + 0.12).project(this.camera), d = Math.hypot((q.x - p.x) * this.a, q.y - p.y); if (d < best) { best = d; hit = c; } }
    if (hit < 0) return; this.cell(hit); this.from = pos.clone(); const i = this.cells[hit]; st.set({ picked: i, shoe: i });
  }
  key(d) { this.vx = -d * 0.045; }
  // khane ki jagah: gend aur deewar ke beech ka mishran
  cell(c) {
    const k = smooth(this.k), x = wrap((c % COLS) - COLS / 2 + this.sx * 3, COLS), y = wrap(Math.floor(c / COLS) - 4 + this.sy * 3, ROWS), lon = (x / COLS) * Math.PI * 2, lat = (y / ROWS) * Math.PI * 0.84, edge = smooth((4.5 - Math.abs(y)) / 0.6);
    pos.set(lerp(Math.sin(lon) * Math.cos(lat) * R, x * GX, k), lerp(Math.sin(lat) * R, y * GY, k), lerp(Math.cos(lon) * Math.cos(lat) * R, 0, k)); pos.y -= 0.1;
    const s = lerp(0.62, 0.8, k) * lerp(edge, 1, k) * this.mix; if (this.mix < 1) pos.multiplyScalar(1 + (1 - this.mix) * 0.8); scl.setScalar(Math.max(0.0001, s)); quat.setFromEuler(eul.set(lerp(-lat * 0.45, 0, k), lerp(lon * 0.85, 0, k) - 0.12, 0));
  }
  update(dt, q, hold, time) {
    const s = this.engine.store.getState(); this.k = damp(this.k, s.near ? 1 : 0, 3.2, dt); this.t.value = time; this.o.value.set(-this.sx * 0.25, -this.sy * 0.25);
    if (!this.held && !this.guest) { this.sx += this.vx + (s.near || calm() ? 0 : dt * 0.022); this.sy += this.vy; this.vx *= Math.exp(-dt * 3); this.vy *= Math.exp(-dt * 3); }
    const z = lerp(this.far, this.tall ? 6.4 : 6.6, smooth(this.k)); if (!this.guest) this.camera.position.set(0, this.tall ? 0 : -0.08, z); this.camera.lookAt(0, this.camera.position.y, 0); this.camera.updateMatrixWorld();
    this.fade = damp(this.fade, this.guest ? 0.9 : 0, 5, dt); const n = this.meshes.map(() => 0);
    for (let c = 0; c < this.cells.length; c++) { const i = this.cells[c], mesh = this.meshes[i]; if (!mesh) continue; this.cell(c); if (this.k < 0.4 && pos.z < -0.15) continue; m4.compose(pos, quat, scl); mesh.setMatrixAt(n[i]++, m4); }
    this.meshes.forEach((mesh, i) => { if (!mesh) return; mesh.count = n[i]; mesh.instanceMatrix.needsUpdate = true; mesh.material.userData.u.uFade.value = Math.max(this.fade, clamp((1 - this.mix) * 1.2)); });
    if (this.guest) this.guest.visible = !this.engine.packing.on;
  }
}
