import * as THREE from 'three';
import { FontLoader } from 'three/addons/loaders/FontLoader.js';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';

let font; const cache = new Map();
export const loadFont = () => (font ??= new FontLoader().loadAsync('./fonts/anton.json').then((f) => (loadFont.font = f)));

let cap; // bade akshar ki unchai, taaki har shabd theek height ka bane
const capHeight = () => (cap ??= Math.max(...loadFont.font.data.glyphs.H.o.split(' ').filter((v) => !isNaN(v)).map(Number)) / 1000 + 0.012);
function glyph(ch, depth) {
  const key = ch + depth;
  if (!cache.has(key)) {
    const g = new TextGeometry(ch, { font: loadFont.font, size: 1, depth, curveSegments: 7, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.012, bevelSegments: 3 });
    g.computeBoundingBox(); const b = g.boundingBox, H = capHeight(); g.translate(-b.min.x, 0, -depth / 2);
    g.scale(1 / H, 1 / H, 1); g.computeBoundingBox(); cache.set(key, g);
  }
  return cache.get(key);
}

// 3D shabd: har akshar apne pairon par khada hai, isliye gir bhi sakta hai. Paint neeche se chadhta hai.
export function createWord(text, { height = 1, width, maxStretch = 1.5, color = '#ddd', depth = 0.16, paint } = {}) {
  const g = new THREE.Group(), list = []; let x = 0;
  for (const ch of text) {
    if (ch === ' ') { x += 0.24; continue; }
    const geo = glyph(ch, depth), w = geo.boundingBox.max.x;
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.42 }), u = { uPaint: { value: -0.1 }, uColor: { value: new THREE.Color(paint ?? color) } };
    if (paint) mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, u);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP=position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vP; uniform float uPaint; uniform vec3 uColor;')
        .replace('#include <color_fragment>', '#include <color_fragment>\nfloat edge=uPaint+.03*sin(vP.x*21.)+.02*sin(vP.x*47.+1.); diffuseColor.rgb=mix(uColor,diffuseColor.rgb,smoothstep(edge-.004,edge+.004,vP.y));');
    };
    const foot = new THREE.Group(), mesh = new THREE.Mesh(geo, mat); mesh.castShadow = mesh.receiveShadow = true;
    mesh.position.x = -w / 2; foot.position.x = x + w / 2; foot.add(mesh); g.add(foot); list.push({ foot, u, w, mat }); x += w + 0.07;
  }
  const total = x - 0.07, sx = width ? Math.min(width / total, height * maxStretch) : height, sy = width ? Math.min(height, sx * 2.6) : height;
  list.forEach((l) => { l.foot.position.x = (l.foot.position.x - total / 2) * sx; l.foot.scale.set(sx, sy, height); l.w *= sx; });
  g.userData = { list, width: total * sx, height: sy };
  return g;
}
