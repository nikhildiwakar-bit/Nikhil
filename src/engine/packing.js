import * as THREE from 'three';
import gsap from 'gsap';
import SHOES from '@/lib/shoes';
import { createShoe } from './shoe';
import { TAN, calm, canvasTexture, dispose } from './util';

const W = 1.12, H = 0.44; let D = 0.62; // dabbe ki lambai, chaudai, unchai (joota = 1)

function label(shoe, w, h, text, size) {
  return canvasTexture(1024, Math.round((1024 * h) / w), (c, cw, ch) => {
    c.fillStyle = shoe.plate; c.fillRect(0, 0, cw, ch); c.fillStyle = '#f7f3ea'; c.textAlign = 'center'; c.textBaseline = 'middle';
    let px = ch * size; c.font = `${px}px "Special Gothic Condensed One"`; const m = c.measureText(text).width; if (m > cw * 0.86) { px *= (cw * 0.86) / m; c.font = `${px}px "Special Gothic Condensed One"`; }
    c.fillText(text, cw / 2, ch / 2 + px * 0.04);
  });
}
function tissue(w, d, seed) {
  const g = new THREE.PlaneGeometry(w, d, 16, 6), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, (Math.sin(i * 12.9898 + seed) * 43758.5453 % 1) * 0.022);
  const n = g.toNonIndexed(); n.computeVertexNormals(); n.translate(0, d / 2, 0); return n;
}

// Chapta gatta → deewarein uthti hain → kaagaz → joota letta hai → dhakkan band → dabba bag tak udta hai.
export class Packing {
  constructor(engine) { this.engine = engine; this.on = false; }
  hurry() { this.tl?.timeScale(3.5); }
  play({ shoe: index, size }) {
    const e = this.engine, store = e.store.getState(), shoe = SHOES[index]; this.on = true; D = Math.max(0.56, (e.hero.index === index && e.hero.whole ? e.hero.whole.geometry.boundingBox.max.y : 0.6) + 0.08); // dabba isi joote ke naap ka
    const root = this.root = new THREE.Group(), box = new THREE.Group(); root.add(box); e.flight.add(root);
    const card = new THREE.MeshStandardMaterial({ color: shoe.plate, roughness: 0.75, side: THREE.DoubleSide }), cream = new THREE.MeshStandardMaterial({ color: '#f5efe3', roughness: 0.9 });
    const print = (t, w, h, s) => new THREE.MeshStandardMaterial({ map: label(shoe, w, h, t, s), roughness: 0.75 });
    // ek deewar apni krease par tiki hai, isliye fold karna bas ek ghumav hai
    const wall = (w, h, mat, x, z, ry) => {
      const yaw = new THREE.Group(), hinge = new THREE.Group(), out = new THREE.Mesh(new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0.004), mat), inn = new THREE.Mesh(new THREE.PlaneGeometry(w, h).rotateY(Math.PI).translate(0, h / 2, -0.004), cream);
      yaw.position.set(x, 0, z); yaw.rotation.y = ry; hinge.rotation.x = Math.PI / 2; hinge.add(out, inn); yaw.add(hinge); box.add(yaw); return hinge;
    };
    const base = new THREE.Mesh(new THREE.BoxGeometry(W, 0.01, D), card); box.add(base);
    const front = wall(W, H, print(shoe.name.toUpperCase(), W, H, 0.7), 0, D / 2, 0), back = wall(W, H, card, 0, -D / 2, Math.PI);
    const right = wall(D, H, print(String(size), D, H, 0.6), W / 2, 0, Math.PI / 2), left = wall(D, H, card, -W / 2, 0, -Math.PI / 2);
    const lid = new THREE.Group(); lid.position.y = H; back.add(lid);
    const top = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.03, D + 0.02).translate(0, D / 2, 0.006), print('D COMPANY', W, D, 0.42)); top.material.map.center.set(0.5, 0.5); top.material.map.rotation = Math.PI;
    const under = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.03, D + 0.02).rotateY(Math.PI).translate(0, D / 2, -0.004), cream);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(W + 0.03, 0.012, 0.1).translate(0, D + 0.02, -0.045), card); lid.add(top, under, lip);
    const paperMat = new THREE.MeshStandardMaterial({ color: '#fff', roughness: 1, side: THREE.DoubleSide, flatShading: true });
    const papers = [1, -1].map((s) => { const h = new THREE.Group(); h.position.set(0, H * 0.96, (s * D) / 2.05); h.rotation.x = s * 0.9; h.add(new THREE.Mesh(tissue(W * 0.95, D * 0.62, s * 7), paperMat)); h.scale.setScalar(0.001); box.add(h); return h; });
    const body = createShoe(index, { shadow: false }), pivot = new THREE.Group(); body.position.y = -0.2; pivot.add(body); root.add(pivot);

    // shuru: wahi jagah jahan joota abhi khada hai
    const screen = store.screen, room = e.rooms[screen]; let A;
    if (room?.dock && screen < 5) A = e.dock(screen); else A = { p: new THREE.Vector3(0, -0.25, -5), q: new THREE.Quaternion(), s: new THREE.Vector3(1, 1, 1) };
    const depth = Math.abs(A.p.z), fit = 0.76 * Math.min(1.1, (e.aspect * 2 * depth * TAN * 0.8) / (W * A.s.x));
    root.position.copy(A.p); root.quaternion.copy(A.q); root.scale.copy(A.s); pivot.position.y = 0.2; box.position.y = 0; box.scale.setScalar(0.001);
    const mid = new THREE.Vector3(0, -0.16 * depth * TAN * 2, -depth), up = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.42, -0.32, 0));
    const bag = document.querySelector('[data-bag]')?.getBoundingClientRect(), far = depth, half = far * TAN;
    const end = bag ? new THREE.Vector3((((bag.left + bag.width / 2) / e.w) * 2 - 1) * half * e.aspect, (1 - ((bag.top + bag.height / 2) / e.h) * 2) * half, -far) : new THREE.Vector3(2, 1.5, -far);

    const tl = this.tl = gsap.timeline({ onComplete: () => { e.flight.remove(root); dispose(box); this.on = false; this.tl = null; e.store.getState().packed(); room?.packed?.(); } });
    const spin = { t: 0 }, q0 = A.q.clone();
    tl.to(root.position, { x: mid.x, y: mid.y, z: mid.z, duration: 0.7, ease: 'power2.inOut' }, 0)
      .to(root.scale, { x: A.s.x * fit, y: A.s.y * fit, z: A.s.z * fit, duration: 0.7 }, 0)
      .to(spin, { t: 1, duration: 0.8, ease: 'power2.inOut', onUpdate: () => root.quaternion.slerpQuaternions(q0, up, spin.t) }, 0)
      .to(pivot.position, { y: 0.98, duration: 0.6, ease: 'power2.out' }, 0.05)
      .to(box.scale, { x: 1, y: 1, z: 1, duration: 0.45, ease: 'back.out(1.4)' }, 0.25)
      .to([front.rotation, back.rotation], { x: 0, duration: 0.5, ease: 'back.out(1.3)' }, 0.75)
      .to([left.rotation, right.rotation], { x: 0, duration: 0.45, ease: 'back.out(1.3)' }, 1.0)
      .fromTo(lid.rotation, { x: 0 }, { x: 0.35, duration: 0.5 }, 0.9)
      .to(papers.map((p) => p.scale), { x: 1, y: 1, z: 1, duration: 0.35, stagger: 0.12, ease: 'back.out(2)' }, 1.35)
      .to(pivot.rotation, { x: -1.35, duration: 0.6, ease: 'power2.inOut' }, 1.5)
      .to(pivot.position, { y: 0.2, z: D / 2 - 0.26, duration: 0.55, ease: 'power2.in' }, 1.85)
      .to(papers[0].rotation, { x: -1.5, duration: 0.4 }, 2.4).to(papers[1].rotation, { x: 1.5, duration: 0.4 }, 2.5)
      .to(lid.rotation, { x: -Math.PI / 2 + 0.0, duration: 0.5, ease: 'power2.in' }, 2.8)
      .set([...papers, pivot], { visible: false }, 3.29) // band dabbe se kaagaz ya joota bahar na jhaanke
      .to(root.scale, { y: '*=0.94', duration: 0.08, yoyo: true, repeat: 1 }, 3.3)
      .to(root.position, { x: end.x, duration: 0.8, ease: 'power1.in' }, 3.55).to(root.position, { y: end.y, duration: 0.8, ease: 'power2.out' }, 3.55)
      .to(root.rotation, { y: '+=4.2', duration: 0.8 }, 3.55).to(root.scale, { x: 0.05, y: 0.05, z: 0.05, duration: 0.8, ease: 'power1.in' }, 3.55);
    if (calm()) tl.timeScale(6);
  }
  update() { if (this.on && this.tl && this.engine.lenis && Math.abs(this.engine.lenis.velocity) > 6) this.hurry(); }
}
