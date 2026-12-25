// Google Scanned Objects ka OBJ (Z upar) + photo → GLB (Y upar).
//   node scripts/obj-to-glb.mjs model.obj texture.png output.glb
import { Document, NodeIO } from '@gltf-transform/core';
import fs from 'node:fs';
const [, , obj, tex, out] = process.argv, v = [], vt = [], vn = [], pos = [], nor = [], uv = [], idx = [], seen = new Map();
for (const line of fs.readFileSync(obj, 'utf8').split('\n')) {
  const [k, ...a] = line.trim().split(/\s+/);
  if (k === 'v') v.push(a.slice(0, 3).map(Number)); else if (k === 'vt') vt.push(a.map(Number)); else if (k === 'vn') vn.push(a.map(Number));
  else if (k === 'f') { const p = a.map((c) => { if (!seen.has(c)) { seen.set(c, seen.size); const [i, t, n] = c.split('/').map((x) => x && Number(x) - 1), P = v[i], N = vn[n] ?? [0, 0, 1], T = vt[t] ?? [0, 0]; pos.push(P[0], P[2], -P[1]); nor.push(N[0], N[2], -N[1]); uv.push(T[0], 1 - T[1]); } return seen.get(c); }); for (let i = 2; i < p.length; i++) idx.push(p[0], p[i - 1], p[i]); }
}
const d = new Document(), b = d.createBuffer(), acc = (t, a) => d.createAccessor().setType(t).setArray(a).setBuffer(b);
const image = d.createTexture('photo').setImage(fs.readFileSync(tex)).setMimeType(/png$/i.test(tex) ? 'image/png' : 'image/jpeg');
const mat = d.createMaterial('shoe').setBaseColorTexture(image).setMetallicFactor(0).setRoughnessFactor(0.62);
const prim = d.createPrimitive().setMaterial(mat).setIndices(acc('SCALAR', new Uint32Array(idx))).setAttribute('POSITION', acc('VEC3', new Float32Array(pos))).setAttribute('NORMAL', acc('VEC3', new Float32Array(nor))).setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(uv)));
d.createScene().addChild(d.createNode().setMesh(d.createMesh().addPrimitive(prim))); await new NodeIO().write(out, d);
console.log(out, idx.length / 3, 'triangles');
