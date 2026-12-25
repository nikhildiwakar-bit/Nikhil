import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import SHOES from '@/lib/shoes';

const files = new Map();
const loader = new GLTFLoader();

// Ek model sirf ek baar download hota hai.
export function loadModel(name, lite) {
  const file = `./models/${name}${lite ? '-lite' : ''}.glb`;
  if (!files.has(file)) {
    files.set(file, loader.loadAsync(file).then((gltf) => {
      let mesh; gltf.scene.updateMatrixWorld(true); gltf.scene.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
      mesh.geometry.applyMatrix4(mesh.matrixWorld); mesh.geometry.computeBoundingBox();
      return { geometry: mesh.geometry, material: mesh.material };
    }).catch((e) => { files.delete(file); throw e; }));
  }
  return files.get(file);
}

// Sab jooton ka ek material: sole panje par mudta hai (Walk), kinaare par suraj ki roshni (Pick), aur dhundhla hona (Ball).
export function shoeMaterial(base) {
  const m = base.clone(); m.envMapIntensity = 1; m.aoMapIntensity = 0.7; m.side = THREE.DoubleSide;
  const u = m.userData.u = {
    uBend: { value: 0 }, uFade: { value: 0 }, uFadeTo: { value: new THREE.Color('#f0f3f0') },
    uRim: { value: new THREE.Color(0, 0, 0) },
  };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      uniform float uBend;
      mat2 bendAt(float x){ float a=uBend*smoothstep(.27,.08,x); return mat2(cos(a),-sin(a),sin(a),cos(a)); }`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
      objectNormal.xy = bendAt(position.x)*objectNormal.xy;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      vec2 hinge=vec2(.17,.01); transformed.xy = bendAt(position.x)*(transformed.xy-hinge)+hinge;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform vec3 uFadeTo,uRim; uniform float uFade;`)
      .replace('#include <opaque_fragment>', `
      float rim=pow(1.-clamp(dot(normalize(vViewPosition),normal),0.,1.),3.); outgoingLight+=uRim*rim;
      #include <opaque_fragment>`)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
      gl_FragColor.rgb=mix(gl_FragColor.rgb,pow(uFadeTo,vec3(1./2.2)),uFade);`);
  };
  m.customProgramCacheKey = () => 'shoe';
  return m;
}

// Turant ek Group deta hai; mesh download hote hi usme aa jata hai.
export function createShoe(index, { lite = false, shadow = true } = {}) {
  const shoe = SHOES[index], g = new THREE.Group(); g.userData.index = index;
  g.userData.ready = loadModel(shoe.model, lite).then(({ geometry, material }) => {
    const mesh = new THREE.Mesh(geometry, shoeMaterial(material));
    mesh.castShadow = shadow; mesh.receiveShadow = shadow; g.add(mesh); g.userData.u = mesh.material.userData.u;
    return g;
  });
  return g;
}
