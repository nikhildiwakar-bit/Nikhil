import * as THREE from 'three';

export const FOV = 30;
export const TAN = Math.tan((FOV * Math.PI) / 360);
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
export const damp = (a, b, speed, dt) => lerp(a, b, 1 - Math.exp(-speed * dt));
export const wrap = (v, n) => ((((v + n / 2) % n) + n) % n) - n / 2;
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// Spring: value ko target tak kheenchta hai, thoda overshoot karke rukta hai.
export class Spring {
  constructor(v = 0, stiff = 120, drag = 14) { this.v = v; this.to = v; this.speed = 0; this.k = stiff; this.d = drag; }
  step(dt) {
    for (let left = Math.min(dt, 0.1); left > 0; left -= 0.01) {
      const h = Math.min(left, 0.01);
      this.speed += ((this.to - this.v) * this.k - this.speed * this.d) * h; this.v += this.speed * h;
    }
    return this.v;
  }
}

export function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export function dispose(root) {
  root.traverse((o) => { o.geometry?.dispose(); [o.material].flat().forEach((m) => { m?.map?.dispose(); m?.dispose(); }); });
}

// Safed studio: farsh par halki parchhai aur dhundhla aaina. Kamre ka saaman `this.content` mein jata hai.
export class Room {
  constructor(engine, { mirror = true, floor = 0, bg = '#ffffff', veil = 0.86 } = {}) {
    this.engine = engine; this.bg = new THREE.Color(bg); this.mirror = mirror;
    this.scene = new THREE.Scene(); this.scene.environment = engine.env; this.scene.environmentIntensity = 0.55;
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 60);
    this.content = new THREE.Group(); this.flip = new THREE.Group(); this.flip.position.y = floor;
    this.content.position.y = -floor; this.flip.add(this.content); this.scene.add(this.flip);
    const key = this.lamp = new THREE.DirectionalLight('#ffffff', 1.9);
    key.position.set(-2.4, 5, 3.4); key.castShadow = true; key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -3, near: 0.5, far: 16 });
    key.shadow.radius = 7; key.shadow.normalBias = 0.02;
    this.scene.add(key, key.target);
    this.floor = new THREE.Group(); this.floor.position.y = floor; this.scene.add(this.floor);
    if (mirror) {
      const plane = new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2);
      this.veil = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ color: bg, transparent: true, opacity: veil, depthWrite: false, toneMapped: false }));
      const shade = new THREE.Mesh(plane, new THREE.ShadowMaterial({ opacity: 0.16, depthWrite: false })); shade.receiveShadow = true;
      this.veil.renderOrder = -2; shade.renderOrder = -1; this.floor.add(this.veil, shade);
    }
  }
  resize() {}
  // height = beech mein kitni unit dikhni chahiye, tilt = camera kitna neeche dekhe
  frame(height, look, tilt) {
    const d = height / 2 / TAN;
    this.camera.position.set(look.x, look.y + Math.sin(tilt) * d, look.z + Math.cos(tilt) * d);
    this.camera.lookAt(look); this.camera.updateMatrixWorld();
  }
  draw(r) {
    r.setClearColor(this.bg, 1); r.clear();
    if (this.mirror) {
      this.floor.visible = false; this.flip.scale.y = -1; r.shadowMap.enabled = false;
      r.render(this.scene, this.camera);
      this.flip.scale.y = 1; this.floor.visible = true; r.shadowMap.enabled = true; r.clearDepth();
    }
    r.render(this.scene, this.camera);
  }
}
