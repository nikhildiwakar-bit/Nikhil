import * as THREE from 'three';
import gsap from 'gsap';
import SHOES from '@/lib/shoes';
import { Room, TAN, calm, damp } from '../util';
import { createShoe, loadModel } from '../shoe';

// Andhera kamra, ek suraj, geela farsh: sab ek hi shader mein. Rang suraj ke beech se bahar jalta hai.
const FRAG = `
varying vec2 vUv; uniform vec2 uView,uSunAt,uShoe; uniform float uR,uFloor,uTime,uBurn; uniform vec3 uA,uB,uRoomA,uRoomB;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
void main(){
  vec2 p=(vUv-.5)*uView; float d=length(p-uSunAt);
  float burn=smoothstep(0.,.12,uBurn*3.2-d); vec3 sun=mix(uA,uB,burn), room=mix(uRoomA,uRoomB,burn);
  float glow=exp(-max(d-uR,0.)*2.1), tight=exp(-max(d-uR,0.)*17.);
  vec3 col=room*.55+sun*glow*.30+sun*tight*.6;
  float ring=1.-smoothstep(0.,.05,abs(uBurn*3.2-d)); ring*=step(.001,uBurn)*step(uBurn,.999);
  vec3 face=sun*(1.+.12*smoothstep(uR*.8,uR,d)); col=mix(col,face,1.-smoothstep(uR-.006,uR+.006,d)); col+=ring*.35*(1.-smoothstep(uR,uR+.1,d));
  if(p.y<uFloor){
    float k=(uFloor-p.y); vec3 wet=room*.4;
    float streak=noise(vec2(p.x*2.2+uTime*.05,p.y*95.-uTime*.35))*.6+noise(vec2(p.x*7.,p.y*210.+uTime*.5))*.4;
    float spread=exp(-pow(abs(p.x-uSunAt.x)/(uR*1.05+k*.9),2.)); float line=exp(-k*26.);
    float block=1.-.72*exp(-pow((p.x-uShoe.x)/uShoe.y,4.))*exp(-k*3.);
    wet+=sun*spread*(pow(streak,2.2)*1.35*exp(-k*1.5)+line*.55)*block; col=wet;
  }
  col+=(hash(gl_FragCoord.xy+fract(uTime))-.5)*.012; float vig=1.-.35*pow(length(p/uView)*1.35,3.); 
  gl_FragColor=vec4(max(col*vig,0.),1.); 
  #include <colorspace_fragment>
}`;

export default class Pick extends Room {
  constructor(engine) {
    super(engine, { mirror: false, bg: '#000000' });
    const i = engine.store.getState().shoe, s = SHOES[i], c = (v) => ({ value: new THREE.Color(v) });
    this.u = { uView: { value: new THREE.Vector2() }, uSunAt: { value: new THREE.Vector2() }, uShoe: { value: new THREE.Vector2(0, 1) }, uR: { value: 0.76 }, uFloor: { value: -0.8 }, uTime: { value: 0 }, uBurn: { value: 1 }, uA: c(s.sun), uB: c(s.sun), uRoomA: c(s.room), uRoomB: c(s.room) };
    this.back = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ uniforms: this.u, fragmentShader: FRAG, vertexShader: 'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy*2.,.9999,1.);}', depthWrite: false }));
    this.back.frustumCulled = false; this.back.renderOrder = -10; this.scene.add(this.back);
    this.scene.environmentIntensity = 0.42; this.lamp.intensity = 1.7; this.lamp.castShadow = false; this.lamp.position.set(-3, 4, 5);
    this.home = new THREE.Group(); this.scene.add(this.home); // joote ka thikana
    this.slot = this.make(i); this.ready = this.slot.shoe.userData.ready; this.swipe = 0;
    this.neighbours(i);
  }
  make(i) {
    const g = new THREE.Group(), shoe = createShoe(i, { shadow: false }); g.add(shoe); this.home.add(g);
    shoe.userData.ready.then(() => shoe.userData.u.uRim.value.set(SHOES[i].sun).multiplyScalar(0.9)); const slot = { g, shoe, i, mid: 0.27 }; shoe.userData.ready.then(() => { slot.mid = shoe.children[0].geometry.boundingBox.max.y / 2; }); return slot;
  }
  neighbours(i) { [1, -1].forEach((d) => loadModel(SHOES[(i + d + SHOES.length) % SHOES.length].model)); }
  resize(w, h) {
    const a = w / h, up = a < 0.9, H = 2, d = H / 2 / TAN; this.camera.position.set(0, 0, d); this.camera.updateMatrixWorld(); this.u.uView.value.set(H * a, H);
    if (up) { this.size = Math.min(a * 2 * 0.86, 1.3); this.home.position.set(0.02, -0.08, 0); this.u.uR.value = Math.min(a * 0.84, 0.75); this.u.uSunAt.value.set(0, -0.08); this.u.uFloor.value = -0.58; }
    else { this.size = Math.min(1.85, a * 1.06); this.home.position.set(a * 0.42, -0.02, 0); this.u.uR.value = 0.76; this.u.uSunAt.value.set(a * 0.25, 0); this.u.uFloor.value = -0.81; }
    this.home.scale.setScalar(this.size); this.u.uShoe.value.set(this.home.position.x, this.size * 0.5);
  }
  dock() { const d = this.slot.shoe; return d; }
  changed(s, o) {
    if (s.shoe === o.shoe) return; const sh = SHOES[s.shoe], was = this.slot, now = (this.slot = this.make(s.shoe)), u = this.u, D = calm() ? 0.01 : 1.25, dir = s.dir || 1;
    u.uA.value.copy(u.uB.value); u.uRoomA.value.copy(u.uRoomB.value); u.uB.value.set(sh.sun); u.uRoomB.value.set(sh.room); u.uBurn.value = 0;
    gsap.killTweensOf(u.uBurn); gsap.to(u.uBurn, { value: 1, duration: D * 1.1, ease: 'power1.inOut' });
    const sx = (this.u.uSunAt.value.x - this.home.position.x) / this.size;
    gsap.fromTo(now.g.scale, { x: 0.02, y: 0.02, z: 0.02 }, { x: 1, y: 1, z: 1, duration: D, ease: 'power3.out', delay: D * 0.12 });
    gsap.fromTo(now.g.position, { x: sx, z: -0.9 }, { x: 0, z: 0, duration: D, ease: 'power3.out', delay: D * 0.12 });
    gsap.fromTo(now.g.rotation, { y: 2.6 * dir }, { y: 0, duration: D * 1.15, ease: 'power3.out', delay: D * 0.08 });
    gsap.killTweensOf([was.g.position, was.g.rotation, was.g.scale]);
    gsap.to(was.g.rotation, { y: -1.4 * dir, duration: D * 0.7, ease: 'power2.in' });
    gsap.to(was.g.position, { x: -2.2 * dir, y: 0.5, z: 1.5, duration: D * 0.75, ease: 'power2.in', onComplete: () => { this.home.remove(was.g); was.shoe.traverse((m) => m.material?.dispose()); } });
    this.neighbours(s.shoe);
  }
  key(d) { const s = this.engine.store.getState(); s.choose(s.shoe + d, d); }
  drag(p) { this.swipe += p.dx * 0.5; }
  up(p) { this.swipe = 0; if (Math.abs(p.dx) > 45 && Math.abs(p.dx) > Math.abs(p.dy)) this.key(p.dx < 0 ? 1 : -1); }
  update(dt, q, hold, time) {
    this.u.uTime.value = time; this.lean = damp(this.lean ?? 0, this.engine.pointer.x * 0.12 + this.swipe, 5, dt);
    const s = this.slot.shoe; s.position.y = -this.slot.mid + (q === 0 ? Math.sin(time * 0.9) * 0.012 : 0); s.rotation.set(0.1, -0.24 + this.lean, 0.23);
    s.visible = !(this.engine.flying && this.engine.f < 1); 
  }
}
