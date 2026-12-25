import * as THREE from 'three';
import { rupees } from '@/lib/shoes';
import { canvasTexture } from './util';

const soft = (r, h, b = 0.03) => new THREE.LatheGeometry([[0, 0], [r - b, 0], [r - b * 0.3, b * 0.3], [r, b], [r, h - b], [r - b * 0.3, h - b * 0.3], [r - b, h], [r * 0.88, h], [r * 0.87, h - 0.008], [0, h - 0.008]].map(([x, y]) => new THREE.Vector2(x, y)), 72);

// Gol thaali jiske kinaare par joote ka naam aur daam chhapa hai. Upar ki satah y = 0 par.
export function createPlate(r, h, color, shoe, ink = '#f6f3ee', times = 6) {
  const g = new THREE.Group(), disc = new THREE.Mesh(soft(r, h), new THREE.MeshStandardMaterial({ color, roughness: 0.38, side: THREE.DoubleSide }));
  disc.position.y = -h; disc.castShadow = disc.receiveShadow = true; g.add(disc);
  if (shoe) {
    const t = canvasTexture(1024, 80, (c, w, H) => {
      c.fillStyle = ink; c.textBaseline = 'middle'; c.font = '44px "Special Gothic Expanded One"'; const s = `${shoe.name.toUpperCase()}  ${rupees(shoe.price)}`, m = c.measureText(s).width; const k = Math.min(1, 860 / m); c.translate(w / 2, H / 2 + 3); c.scale(k, 1); c.textAlign = 'center'; c.fillText(s, 0, 0);
    });
    t.wrapS = THREE.RepeatWrapping; t.repeat.x = times;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.002, r + 0.002, (Math.PI * 2 * r) / times * (80 / 1024), 72, 1, true), new THREE.MeshBasicMaterial({ map: t, transparent: true, toneMapped: false })); ring.position.y = -h / 2; g.add(ring);
  }
  return g;
}
