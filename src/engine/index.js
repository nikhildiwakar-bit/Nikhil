import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import gsap from 'gsap';
import Lenis from 'lenis';
import SHOES from '@/lib/shoes';
import { useShop } from '@/lib/store';
import { FOV, TAN, calm, clamp, damp, smooth } from './util';
import { loadModel } from './shoe';
import { loadFont } from './letters';
import { Hero } from './layers';
import { Packing } from './packing';
import Pick from './rooms/pick';
import Look from './rooms/look';
import Line from './rooms/line';
import Walk from './rooms/walk';
import Ball from './rooms/ball';
import Portraits from './rooms/portraits';
import Stories from './rooms/stories';
import Nest from './rooms/nest';

const ROOMS = [Pick, Look, Line, Walk, Ball, Portraits, Stories, Nest];

// Poore page ka ek hi canvas. Har screen ek kamra hai; sirf wahi 1-2 kamre bante hain jo dikh rahe hain.
export class Engine {
  constructor(canvas) {
    this.canvas = canvas; this.store = useShop; this.stages = [...document.querySelectorAll('[data-stage]')];
    this.sections = this.stages.map((s) => s.parentElement); this.rooms = []; this.off = []; this.time = 0; this.p = 0; this.pointer = { x: 0, y: 0 };
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.autoClear = false; r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 0.92; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    r.info.autoReset = true; r.setScissorTest(true);
    const pm = new THREE.PMREMGenerator(r); this.env = pm.fromScene(new RoomEnvironment(), 0.03).texture; pm.dispose();
    this.dpr = Math.min(devicePixelRatio, 2); this.slow = 0;
    this.flight = new THREE.Scene(); this.flight.environment = this.env; this.flight.environmentIntensity = 0.62;
    this.flightCam = new THREE.PerspectiveCamera(FOV, 1, 0.05, 60);
    const l = new THREE.DirectionalLight('#fff', 2.1); l.position.set(-2.4, 4, 4); this.flight.add(l);
    this.hero = new Hero(); this.hero.group.matrixAutoUpdate = true; this.flying = false; this.f = 0;
    this.packing = new Packing(this);
  }

  async start() {
    this.resize(); this.listen();
    await Promise.all([loadModel(SHOES[this.store.getState().shoe].model), loadFont()]);
    if (this.dead) return;
    this.build(0); await this.hero.show(this.store.getState().shoe); await this.rooms[0].ready;
    if (this.dead) return;
    gsap.ticker.lagSmoothing(200, 33); this.tick = (t, ms) => this.frame(Math.min(ms / 1000, 0.1)); gsap.ticker.add(this.tick);
    this.store.setState({ ready: true });
    this.queue();
  }

  // Baaki kamre baad mein, ek-ek karke, jab page ruka ho.
  queue() {
    const next = () => {
      if (this.dead) return;
      const todo = ROOMS.map((_, i) => i).filter((i) => !this.rooms[i]).sort((a, b) => Math.abs(a - this.p) - Math.abs(b - this.p))[0];
      if (todo === undefined) return;
      if (Math.abs(this.lenis?.velocity ?? 0) < 0.1) this.build(todo);
      this.later = setTimeout(next, 260);
    };
    this.later = setTimeout(next, 900);
  }

  build(i) {
    if (this.rooms[i]) return this.rooms[i];
    const room = (this.rooms[i] = new ROOMS[i](this)); room.resize(this.w, this.h);
    this.r.compileAsync?.(room.scene, room.camera).catch(() => {});
    return room;
  }

  listen() {
    const on = (el, ev, fn, o) => { el.addEventListener(ev, fn, o); this.off.push(() => el.removeEventListener(ev, fn, o)); };
    on(window, 'resize', () => this.resize());
    if (!calm()) { this.lenis = new Lenis({ autoRaf: false, lerp: 0.11 }); this.raf = (t) => this.lenis.raf(t * 1000); gsap.ticker.add(this.raf); }
    on(window, 'pointermove', (e) => { this.pointer.x = (e.clientX / this.w) * 2 - 1; this.pointer.y = 1 - (e.clientY / this.h) * 2; });
    // Khinchna aur tap karna: jis screen par ungli hai, usi kamre ko batao.
    this.stages.forEach((stage, i) => {
      let d = null;
      const pt = (e) => { const b = stage.getBoundingClientRect(); return { x: ((e.clientX - b.left) / b.width) * 2 - 1, y: 1 - ((e.clientY - b.top) / b.height) * 2, px: e.clientX, py: e.clientY }; };
      on(stage, 'pointerdown', (e) => {
        if (e.button || e.target.closest('button,a,input,[data-ui]')) return;
        const p = pt(e); d = { ...p, sx: e.clientX, sy: e.clientY, t: performance.now(), id: e.pointerId }; this.rooms[i]?.down?.(p); if (e.pointerType === 'mouse') stage.setPointerCapture(e.pointerId);
      });
      on(stage, 'pointermove', (e) => { const p = pt(e); if (d && d.id === e.pointerId) { this.rooms[i]?.drag?.({ ...p, dx: p.x - d.x, dy: p.y - d.y, tx: (e.clientX - d.sx) / this.h, touch: e.pointerType !== 'mouse' }); d.x = p.x; d.y = p.y; } else this.rooms[i]?.hover?.(p, stage); });
      const up = (e) => {
        if (!d || d.id !== e.pointerId) return; const dx = e.clientX - d.sx, dy = e.clientY - d.sy, tap = Math.hypot(dx, dy) < 9 && performance.now() - d.t < 450 && e.type === 'pointerup';
        this.rooms[i]?.up?.({ ...pt(e), dx, dy, tap }); d = null;
      };
      on(stage, 'pointerup', up); on(stage, 'pointercancel', up);
    });
    on(window, 'keydown', (e) => {
      const s = this.store.getState(); if (e.target.closest?.('input') || s.bagOpen) return;
      if (e.key === 'Escape') { s.set({ picked: null, portrait: null, back: false }); return; }
      const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { this.rooms[s.screen]?.key?.(d); e.preventDefault(); }
    });
    this.off.push(this.store.subscribe((s, o) => {
      if (s.shoe !== o.shoe) this.hero.show(s.shoe);
      if (s.packing && !o.packing) this.packing.play(s.packing); else if (s.packing?.hurry) this.packing.hurry();
      this.rooms.forEach((r) => r?.changed?.(s, o));
    }));
  }

  resize() {
    const s = this.stages[0].getBoundingClientRect(); this.w = s.width; this.h = s.height;
    this.r.setPixelRatio(this.dpr); this.r.setSize(this.w, this.h, false);
    this.canvas.style.height = this.h + 'px';
    this.flightCam.aspect = this.w / this.h; this.flightCam.updateProjectionMatrix();
    this.rooms.forEach((r) => { r.camera.aspect = this.w / this.h; r.camera.updateProjectionMatrix(); r.resize(this.w, this.h); });
    this.lenis?.resize();
  }
  get aspect() { return this.w / this.h; }

  goTo(i, hold = 0) {
    const s = this.sections[i], y = s.offsetTop + (s.offsetHeight - this.h) * hold;
    if (this.lenis) this.lenis.scrollTo(y, { duration: clamp(Math.abs(y - scrollY) / this.h * 0.35, 0.7, 2) }); else window.scrollTo(0, y);
  }

  frame(dt) {
    this.time += dt; const { h, w, r } = this, tops = this.stages.map((s) => s.getBoundingClientRect().top);
    // p = kitni screen scroll ho chuki, jaise 2.4
    let p = 0; tops.forEach((t, i) => { if (i && t < h) p = i - clamp(t / h); }); this.p = p;
    const holds = this.sections.map((s, i) => { const x = s.offsetHeight - h; return x > 4 ? clamp(-s.getBoundingClientRect().top / x) : 0; });
    const now = Math.round(p); if (now !== this.store.getState().screen) this.store.setState({ screen: now, ...(now !== 5 && { portrait: null }), ...(now !== 6 && { back: false }), ...(now !== 4 && { picked: null }) });
    this.settle(dt, tops);

    const seen = tops.map((t, i) => i).filter((i) => tops[i] < h - 0.5 && tops[i] > -h + 0.5);
    seen.forEach((i) => { const room = this.build(i); if (room.camera.aspect !== w / h) { room.camera.aspect = w / h; room.camera.updateProjectionMatrix(); } room.update(dt, tops[i] / h, holds[i], this.time); });
    this.fly(dt, p);
    for (const i of seen) {
      const top = tops[i], y0 = Math.max(0, top), y1 = Math.min(h, top + h);
      r.setViewport(0, -top, w, h); r.setScissor(0, h - y1, w, y1 - y0); this.rooms[i].draw(r);
    }
    this.packing.update(dt);
    if (this.flying || this.packing.on) { r.setViewport(0, 0, w, h); r.setScissor(0, 0, w, h); r.clearDepth(); r.shadowMap.enabled = false; r.render(this.flight, this.flightCam); r.shadowMap.enabled = true; }
    this.pace(dt);
  }

  // Joota Pick → Look → Line ke beech udta hai: dono thikano ke beech seedhi line, ek dheema chakkar.
  fly(dt, p) {
    if (p > 2.6 || this.packing.on) { this.flying = false; this.f = clamp(p, 0, 2); }
    this.f = damp(this.f, clamp(p, 0, 2), 14, dt); if (Math.abs(this.f - clamp(p, 0, 2)) < 0.0015) this.f = clamp(p, 0, 2);
    const a = Math.min(1, Math.floor(this.f)), t = this.f - a, was = this.flying, H = this.hero;
    this.flying = t > 0 && t < 1 && p <= 2.6 && !this.packing.on && !!H.whole;
    if (this.flying) {
      const A = this.dock(a), B = this.dock(a + 1), e = t, g = H.group;
      if (g.parent !== this.flight) this.flight.add(g);
      g.position.lerpVectors(A.p, B.p, e); g.scale.lerpVectors(A.s, B.s, e);
      g.quaternion.slerpQuaternions(A.q, B.q, smooth(e)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), smooth(e) * Math.PI * 2));
      const shut = this.store.getState().shut; H.open = shut ? 0 : a === 0 ? smooth((t - 0.45) / 0.55) : smooth(1 - t / 0.5); if (a === 0) H.active.fill(0); else H.active = H.active.map((v) => v * Math.max(0, 1 - dt * 8));
      H.pose(); if (H.u) H.u.uRim.value.set(SHOES[H.index]?.sun ?? '#000').multiplyScalar(a === 0 ? 0.9 * (1 - t) : 0);
    } else if (was || H.group.parent !== this.rooms[1]?.content) this.rooms[1]?.takeHero?.(H);
  }
  dock(i) {
    const room = this.build(i), d = room.dock(); d.updateWorldMatrix(true, false);
    const m = new THREE.Matrix4().multiplyMatrices(room.camera.matrixWorldInverse, d.matrixWorld), o = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3() };
    m.decompose(o.p, o.q, o.s); return o;
  }

  // Screen ke paas ruko to page khud wahan pahunch jata hai.
  settle(dt, tops) {
    if (!this.lenis) return; const v = Math.abs(this.lenis.velocity); this.still = v < 0.02 ? (this.still ?? 0) + dt : 0;
    if (this.still > 0.22 && this.still < 0.5) {
      const t = tops.filter((x) => Math.abs(x) > 1.5 && Math.abs(x) < this.h * 0.42).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
      if (t !== undefined && !this.store.getState().bagOpen) { this.still = 1; this.lenis.scrollTo(scrollY + t, { duration: 0.8 }); }
    }
  }
  // Machine dheemi ho to thoda kam sharp, par kabhi 1 se neeche nahi.
  pace(dt) {
    this.slow = damp(this.slow, dt > 0.026 ? 1 : 0, 0.7, dt);
    if (this.slow > 0.75 && this.dpr > 1) { this.dpr = Math.max(1, this.dpr - 0.25); this.slow = 0; this.r.setPixelRatio(this.dpr); this.r.setSize(this.w, this.h, false); }
  }
  // Kamre ki jagah → screen ke pixel
  project(room, v) { const q = v.clone().project(room.camera); return { x: (q.x * 0.5 + 0.5) * this.w, y: (0.5 - q.y * 0.5) * this.h }; }

  destroy() {
    this.dead = true; clearTimeout(this.later); gsap.ticker.remove(this.tick); gsap.ticker.remove(this.raf); this.lenis?.destroy();
    this.off.forEach((f) => f()); this.rooms.forEach((r) => r?.destroy?.()); this.r.dispose();
  }
}
export { TAN };
