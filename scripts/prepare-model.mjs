// Kisi bhi shoe .glb ko site ke liye taiyaar karta hai.
//   node scripts/prepare-model.mjs input.glb output-naam [rotateY-degrees]
// Nateeja: public/models/<naam>.glb (full) aur public/models/<naam>-lite.glb (halka)
// Pehle ek baar: npm i -D @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
import { NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { flatten, join, weld, simplify, prune, dedup, textureCompress, clearNodeTransform, transformMesh, cloneDocument } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import path from 'node:path';

const [, , input, name, rot = '0'] = process.argv;
if (!input || !name) { console.error('Use: node scripts/prepare-model.mjs input.glb naam [rotateY]'); process.exit(1); }

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
doc.getRoot().listExtensionsUsed().filter((e) => e.extensionName === 'KHR_materials_variants').forEach((e) => e.dispose());
await doc.transform(flatten(), join(), dedup(), prune());

// Ek jaisa size aur disha: lambai 1, beech mein, toe right (+x), sole zameen par (y = 0).
const a = (Number(rot) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
const scene = doc.getRoot().listScenes()[0];
const meshNodes = doc.getRoot().listNodes().filter((n) => n.getMesh());
for (const n of meshNodes) { clearNodeTransform(n); transformMesh(n.getMesh(), [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); }
const { min, max } = getBounds(scene);
const k = 1 / (max[0] - min[0]);
for (const n of meshNodes) transformMesh(n.getMesh(), [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, (-(min[0] + max[0]) / 2) * k, -min[1] * k, (-(min[2] + max[2]) / 2) * k, 1]);

const out = path.resolve(import.meta.dirname, '../public/models');
async function save(file, ratio, size) {
  const d = cloneDocument(doc);
  await d.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio, error: ratio < 0.5 ? 0.02 : 0.002 }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [size, size], quality: 82 }), prune());
  await io.write(path.join(out, file), d);
  const tris = d.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((t, p) => t + p.getIndices().getCount() / 3, 0);
  console.log(file, Math.round(tris), 'triangles');
}
await save(`${name}.glb`, 0.8, 1024);
await save(`${name}-lite.glb`, 0.13, 256);
const b = getBounds(scene); console.log('size', b.min, b.max);
