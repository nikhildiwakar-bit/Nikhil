import * as THREE from 'three';
import gsap from 'gsap';
import SHOES, { PORTRAITS, byId } from '@/lib/shoes';
import { Room, Spring, TAN, calm, clamp, damp } from '../util';
import { createShoe } from '../shoe';
import { createBird } from '../birds';

// shape, chaudai, unchai, [x,y] laptop par, [x,y,scale] phone par
const F = [
  { kind: 'rect', w: 1.02, h: 0.74, at: [-1.55, -0.52], up: [-0.47, -0.36, 0.82], toe: -1 },
  { kind: 'arch', w: 1.0, h: 1.26, at: [-0.45, -0.2], up: [-0.47, 0.42, 0.8], toe: 1 },
  { kind: 'round', w: 0.98, h: 0.98, at: [0.6, 0.35], up: [0.47, 0.5, 0.8], toe: 1 },
  { kind: 'rect', w: 0.98, h: 0.72, at: [0.6, -0.65], up: [0.02, -1.05, 0.82], toe: -1 },
  { kind: 'arch', w: 0.92, h: 1.3, at: [1.68, -0.22], up: [0.47, -0.3, 0.72], toe: -1 },
];
function outline(kind, w, h, P = THREE.Shape) {
  const s = new P(), x = w / 2, y = h / 2, r = 0.13 * Math.min(1, w); if (kind === 'round') { s.absarc(0, 0, x, 0, Math.PI * 2, false); return s; }
  s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  if (kind === 'arch') s.absarc(0, y - x, x, 0, Math.PI, false); else { s.absarc(x - r, y - r, r, 0, Math.PI / 2, false); s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false); }
  s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false); return s;
}
export default class Portraits extends Room {
  constructor(engine) {
    super(engine, { mirror: false, bg: '#ffffff' }); this.lamp.position.set(-2.2, 4, 5);
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(30, 20), new THREE.ShadowMaterial({ opacity: 0.17 })); wall.position.z = -0.16; wall.receiveShadow = true; this.scene.add(wall); this.cam = new THREE.Vector3(0, 0, 8); this.zoom = 0;
    this.frames = PORTRAITS.map((p, i) => {
      const f = F[i], s = SHOES[byId(p.shoe)], g = new THREE.Group(), rock = new THREE.Group(), top = f.h / 2; g.add(rock); rock.position.y = top; const inner = new THREE.Group(); inner.position.y = -top; rock.add(inner);
      const color = p.shoe === 'raven' ? '#e9eaf0' : p.shoe === 'macaw' ? '#1c5fe0' : s.plate, lacquer = new THREE.MeshPhysicalMaterial({ color, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.12 });
      [[0, 0.045, 0.1, -0.1], [0.055, 0.03, 0.07, -0.05]].forEach(([cut, bevel, depth, z]) => { const sh = outline(f.kind, f.w - cut * 2, f.h - cut * 2); sh.holes.push(outline(f.kind, f.w - 0.26, f.h - 0.26, THREE.Path)); const m = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth, bevelSize: bevel * 0.7, bevelThickness: bevel, bevelSegments: 6, curveSegments: 40, bevelOffset: -bevel * 0.7 }), lacquer); m.position.z = z; m.castShadow = m.receiveShadow = true; inner.add(m); });
      const pts = outline(f.kind, f.w - 0.2, f.h - 0.2).getSpacedPoints(Math.round((f.w + f.h) * 34)), beads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0095, 10, 8), new THREE.MeshStandardMaterial({ color: p.shoe === 'raven' ? '#22232a' : p.shoe === 'macaw' ? '#ffc53d' : '#fff3df', roughness: 0.25 }), pts.length); pts.forEach((q, k) => beads.setMatrixAt(k, new THREE.Matrix4().makeTranslation(q.x, q.y, 0.068))); inner.add(beads);
      const bird = createBird(p.shoe), pw = f.w - 0.16, ph = f.h - 0.16, film = new THREE.Mesh(new THREE.ShapeGeometry(outline(f.kind, pw, ph), 40), new THREE.MeshBasicMaterial({ map: bird, toneMapped: false })); film.position.z = -0.09;
      const uv = film.geometry.attributes.uv, po = film.geometry.attributes.position, k = Math.max(pw / 512, ph / 640) * 1.12; for (let n = 0; n < uv.count; n++) uv.setXY(n, po.getX(n) / (512 * k) + 0.5 - (f.kind === 'rect' ? 0.03 : 0.02), po.getY(n) / (640 * k) + (f.kind === 'rect' ? 0.63 : f.kind === 'round' ? 0.6 : 0.52)); inner.add(film);
      const pin = new THREE.Mesh(new THREE.SphereGeometry(0.024, 16, 12), lacquer); pin.position.set(0, top + 0.12, 0); pin.castShadow = true; g.add(pin); const rope = new THREE.Line(new THREE.BufferGeometry().setFromPoints([[-0.15, -0.0], [0, 0.12], [0.15, -0.0]].map(([x, y]) => new THREE.Vector3(x, y, -0.03))), new THREE.LineBasicMaterial({ color: '#17120f' })); rock.add(rope);
      const shoe = createShoe(byId(p.shoe)), stand = new THREE.Group(); stand.add(shoe); inner.add(stand); this.scene.add(g);
      return { ...f, g, rock, stand, shoe, film, bird, home: new THREE.Vector3(f.toe * 0.16, -f.h / 2 + 0.06, 0.16), sway: new Spring(0, 40, 2.4) };
    });
  }
  resize(w, h) {
    this.a = w / h; this.tall = this.a < 0.9; const H = this.tall ? Math.max(3.55, 2.02 / this.a) : Math.max(2.45, 4.4 / this.a); this.camHome = new THREE.Vector3(0, this.tall ? 0.44 : 0.03, H / 2 / TAN);
    this.frames.forEach((f) => { const p = this.tall ? f.up : [...f.at, 1]; f.g.position.set(p[0], p[1], 0); f.g.scale.setScalar(p[2]); });
  }
  near(p) { let hit = null; this.frames.forEach((f, i) => { const c = f.g.position.clone().project(this.camera), e = new THREE.Vector3(f.g.position.x + (f.w / 2) * f.g.scale.x, f.g.position.y + (f.h / 2) * f.g.scale.x, 0).project(this.camera); if (Math.abs(p.x - c.x) < e.x - c.x && Math.abs(p.y - c.y) < e.y - c.y) hit = i; }); return hit; }
  hover(p, el) { const on = this.engine.store.getState().portrait === null ? this.near(p) : null; if (on !== this.over) { this.over = on; el.style.cursor = on === null ? '' : 'pointer'; if (on !== null) this.frames[on].sway.speed += 0.5; } }
  up(p) { const s = this.engine.store.getState(); if (p.tap && s.portrait === null) { const i = this.near(p); if (i !== null) s.set({ portrait: i, shoe: byId(PORTRAITS[i].shoe) }); } }
  drag(p) { const i = this.engine.store.getState().portrait; if (i !== null) this.frames[i].stand.rotation.y += p.dx * 2.6; }
  key(d) { const s = this.engine.store.getState(); if (s.portrait !== null) { const i = (s.portrait + d + 5) % 5; s.set({ portrait: i, shoe: byId(PORTRAITS[i].shoe) }); } }
  changed(s, o) {
    if (s.portrait === o.portrait) return; const T = calm() ? 0.01 : 1.15; gsap.to(this, { zoom: s.portrait === null ? 0 : 1, duration: T, ease: 'power2.inOut' }); if (s.portrait !== null) this.target = s.portrait;
    [s.portrait, o.portrait].forEach((i) => { if (i === null) return; const f = this.frames[i], open = i === s.portrait; gsap.killTweensOf([f.stand.position, f.stand.rotation, f.stand.scale]); const k = open ? this.inside(f) : { p: f.home, s: 0.52, r: 0 }; gsap.to(f.stand.position, { x: k.p.x, y: k.p.y, z: k.p.z, duration: T, ease: 'power2.inOut' }); gsap.to(f.stand.scale, { x: k.s, y: k.s, z: k.s, duration: T }); gsap.to(f.stand.rotation, { y: open ? 0 : 0, duration: T }); });
  }
  // andar: film poori khidki bharti hai, joota uske saamne
  inside(f) { const w = (f.w - 0.27) * f.g.scale.x, h = (f.h - 0.27) * f.g.scale.x, view = Math.min(h, w / this.a) * (f.kind === 'round' ? 0.72 : f.kind === 'arch' ? 0.84 : 0.97); this.view = view; const s = f.g.scale.x; return { p: new THREE.Vector3(0, (-view * (this.tall ? 0.2 : 0.4)) / s, 0.1), s: (Math.min(view * 0.62, view * this.a * 0.7) / s), r: 0 }; }
  update(dt, q, hold, time) {
    const s = this.engine.store.getState(), f = this.frames[this.target ?? 0], P = this.engine.pointer, open = s.portrait; this.lx = damp(this.lx ?? 0, P.x, 3, dt); this.ly = damp(this.ly ?? 0, P.y, 3, dt);
    const home = this.camHome; if (this.zoom > 0) this.inside(f); const d1 = (this.view ?? 1) / 2 / TAN - 0.0, d = home.z * Math.pow(d1 / home.z, this.zoom), g = (home.z - d) / (home.z - d1 || 1), k = 1 - this.zoom; // har pal ek jaisa zoom
    this.camera.position.set(home.x + (f.g.position.x - home.x) * g + this.lx * 0.32 * k, home.y + (f.g.position.y - home.y) * g + this.ly * 0.14 * k, d); this.camera.lookAt(this.camera.position.x - this.lx * 0.32 * k, this.camera.position.y - this.ly * 0.14 * k, 0); this.camera.updateMatrixWorld();
    this.frames.forEach((r, i) => {
      if (!this.set) { r.stand.position.copy(r.home); r.stand.scale.setScalar(0.52); } r.shoe.rotation.y = r.toe > 0 ? -0.35 : Math.PI + 0.35;
      r.rock.rotation.z = (r.sway.step(dt) * 0.12 + Math.sin(time * 0.7 + i * 1.3) * 0.006) * (i === this.target ? k : 1); r.g.visible = this.zoom < 0.995 || i === this.target;
      if (Math.abs(q) < 0.9 && (open === null || i === open) && Math.floor(time * 20) % 5 === i % 5 || open === i) r.bird.userData.play(time);
    }); this.set = true;
  }
  destroy() { gsap.killTweensOf(this); }
}
