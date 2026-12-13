import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Procedural plants and water for outdoor rooms.

// Seeded random so the tree is the same on every visit.
export function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function taperedTube(curve, r0, r1, segments, radial, barkTile) {
  const frames = curve.computeFrenetFrames(segments, false);
  const positions = [], normals = [], uvs = [], index = [];
  const length = curve.getLength();
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    curve.getPointAt(t, p);
    const r = THREE.MathUtils.lerp(r0, r1, Math.pow(t, 0.8));
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      n.copy(frames.normals[i]).multiplyScalar(Math.cos(a)).addScaledVector(frames.binormals[i], Math.sin(a)).normalize();
      positions.push(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r);
      normals.push(n.x, n.y, n.z);
      // around: circumference in meters; along: distance in meters
      uvs.push((j / radial) * (2 * Math.PI * Math.max(r0, 0.05)) / barkTile, (t * length) / barkTile);
    }
  }
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j, b = a + radial + 1;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(index);
  return g;
}

// Painted from the left leaf of an ambientCG texture, darker at the back so one card has depth.
export function leafClusterTexture(leafImage, { seed = 7, size = 512, count = 22 } = {}) {
  const rand = seededRandom(seed);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const sw = leafImage.width / 2, sh = leafImage.height; // left leaf only
  for (let i = 0; i < count; i++) {
    const layer = i / count; // early = back (dark), late = front (bright)
    const angle = rand() * Math.PI * 2;
    const dist = (0.08 + rand() * 0.28) * size;
    const x = size / 2 + Math.cos(angle) * dist * 0.9;
    const y = size / 2 + Math.sin(angle) * dist * 0.75;
    const scale = (0.36 + rand() * 0.16) * size / sh;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle + Math.PI / 2 + (rand() - 0.5) * 0.8);
    ctx.filter = `brightness(${(0.55 + layer * 0.55).toFixed(2)}) saturate(${(0.9 + rand() * 0.3).toFixed(2)}) hue-rotate(${Math.round((rand() - 0.6) * 14)}deg)`;
    ctx.drawImage(leafImage, 0, 0, sw, sh, (-sw * scale) / 2, -sh * scale * 0.95, sw * scale, sh * scale);
    ctx.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Normals point out from `center` so flat cards shade like one round crown.
function foliageMaterial(map, { center, swayAmount = 0.04, color = 0xffffff, roughness = 0.75, upNormals = false }) {
  const material = new THREE.MeshStandardMaterial({
    map, color, roughness, metalness: 0,
    alphaTest: 0.5, side: THREE.DoubleSide,
  });
  const uniforms = { uTime: { value: 0 }, uCenter: { value: center.clone() }, uSway: { value: swayAmount } };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uTime;
        uniform vec3 uCenter;
        uniform float uSway;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 basePos = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        #else
          vec3 basePos = vec3(0.0);
        #endif
        // Tips move more than bases; each card has its own phase.
        float phase = dot(basePos, vec3(1.7, 0.9, 1.3));
        float bend = uSway * (uv.y + 0.3);
        transformed.x += sin(uTime * 1.3 + phase) * bend;
        transformed.z += cos(uTime * 1.1 + phase * 1.3) * bend * 0.7;`)
      .replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>
        ${upNormals
          ? 'transformedNormal = normalize(normalMatrix * vec3(0.0, 1.0, 0.0));'
          : `vec3 crown = normalize((instanceMatrix * vec4(position, 1.0)).xyz - uCenter + vec3(0.0, 0.35, 0.0));
             transformedNormal = normalize(normalMatrix * crown);`}`);
    // Both faces use the same normal (no flip for the back face).
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''),
    );
  };
  material.userData.uniforms = uniforms;
  return material;
}

// Twisted fig with a wide crown and buttress roots.
export function createTree({ barkMaterial, leafTexture, position, seed = 3, leafCount = 450, height = 5.2 }) {
  const rand = seededRandom(seed);
  const group = new THREE.Group();
  group.name = 'heroTree';
  group.position.copy(position);
  const geometries = [];
  const tips = [];

  function branch(start, dir, length, radius, depth) {
    const points = [start.clone()];
    const p = start.clone(), d = dir.clone();
    const steps = 4;
    for (let i = 1; i <= steps; i++) {
      d.x += (rand() - 0.5) * 0.45;
      d.z += (rand() - 0.5) * 0.45;
      d.y += depth === 0 ? 0.05 : -0.04; // trunk climbs, limbs droop slightly
      d.normalize();
      p.addScaledVector(d, length / steps);
      points.push(p.clone());
    }
    const curve = new THREE.CatmullRomCurve3(points);
    const endRadius = radius * (depth === 0 ? 0.55 : 0.45);
    geometries.push(taperedTube(curve, radius, endRadius, depth === 0 ? 14 : 8, depth === 0 ? 14 : depth === 1 ? 9 : 6, 1.2));
    const end = points[points.length - 1];
    if (depth >= 3 || radius < 0.035) {
      tips.push({ point: end, dir: d.clone() });
      return;
    }
    // Extra leaves partway along thin branches.
    if (depth >= 2) tips.push({ point: curve.getPointAt(0.55), dir: d.clone() });
    const children = depth === 0 ? 4 : 2 + (rand() < 0.5 ? 1 : 0);
    for (let i = 0; i < children; i++) {
      // Wide, low limbs: a fig's crown spreads out more than it climbs.
      const spread = depth === 0 ? 1.15 : 0.8;
      const yaw = (i / children) * Math.PI * 2 + rand() * 0.9;
      const child = new THREE.Vector3(Math.cos(yaw) * spread, depth === 0 ? 0.5 : 0.3 + rand() * 0.3, Math.sin(yaw) * spread)
        .add(d.clone().multiplyScalar(0.5)).normalize();
      branch(end, child, length * (0.62 + rand() * 0.12), endRadius * 0.92, depth + 1);
    }
  }

  branch(new THREE.Vector3(0, -0.1, 0), new THREE.Vector3(0.12, 1, -0.05).normalize(), height * 0.48, 0.3, 0);

  // Buttress roots double as hiding spots.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rand() * 0.5;
    const out = 0.9 + rand() * 0.7;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a) * 0.12, 0.55, Math.sin(a) * 0.12),
      new THREE.Vector3(Math.cos(a) * 0.35, 0.18, Math.sin(a) * 0.35),
      new THREE.Vector3(Math.cos(a) * out * 0.7, 0.02, Math.sin(a) * out * 0.7),
      new THREE.Vector3(Math.cos(a) * out, -0.08, Math.sin(a) * out),
    ]);
    geometries.push(taperedTube(curve, 0.13, 0.025, 10, 7, 1.2));
  }

  const wood = new THREE.Mesh(mergeGeometries(geometries), barkMaterial);
  wood.castShadow = wood.receiveShadow = true;
  wood.name = 'treeWood';
  group.add(wood);
  geometries.forEach((g) => g.dispose());

  const crownCenter = new THREE.Vector3();
  tips.forEach((t) => crownCenter.add(t.point));
  crownCenter.divideScalar(tips.length);
  const card = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const material = foliageMaterial(leafTexture, { center: crownCenter, swayAmount: 0.035, color: 0xe6f0cc });
  const leaves = new THREE.InstancedMesh(card, material, leafCount);
  leaves.name = 'treeLeaves';
  leaves.castShadow = true;
  leaves.receiveShadow = true;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), pos = new THREE.Vector3();
  const e = new THREE.Euler();
  for (let i = 0; i < leafCount; i++) {
    const tip = tips[i % tips.length];
    // leaves hang a little below their twig
    pos.copy(tip.point).add(new THREE.Vector3((rand() - 0.5) * 0.9, (rand() - 0.6) * 0.8, (rand() - 0.5) * 0.9));
    e.set((rand() - 0.5) * 1.4, rand() * Math.PI * 2, (rand() - 0.5) * 1.4);
    q.setFromEuler(e);
    s.setScalar(0.75 + rand() * 0.55);
    leaves.setMatrixAt(i, m.compose(pos, q, s));
  }
  leaves.instanceMatrix.needsUpdate = true;
  leaves.computeBoundingSphere();
  leaves.raycast = () => {}; // taps go through the leaves to what is behind
  group.add(leaves);

  group.userData.update = (time) => { material.userData.uniforms.uTime.value = time; };
  group.userData.crownCenter = crownCenter.clone().add(position);
  return group;
}

function grassTexture(seed = 11, size = 256) {
  const rand = seededRandom(seed);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  for (let i = 0; i < 70; i++) {
    const x0 = size * (0.15 + rand() * 0.7);
    const h = size * (0.45 + rand() * 0.5);
    const lean = (rand() - 0.5) * size * 0.35;
    const w = 2 + rand() * 3.5;
    const g = ctx.createLinearGradient(0, size, 0, size - h);
    const dry = rand() < 0.35;
    g.addColorStop(0, dry ? '#5e4a22' : '#2f4a1c');
    g.addColorStop(1, dry ? '#c9a964' : '#93a956');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x0 - w, size);
    ctx.quadraticCurveTo(x0 + lean * 0.3, size - h * 0.6, x0 + lean, size - h);
    ctx.quadraticCurveTo(x0 + lean * 0.3 + w * 0.5, size - h * 0.6, x0 + w, size);
    ctx.closePath();
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createGrass(spots, { seed = 5 } = {}) {
  const rand = seededRandom(seed);
  const a = new THREE.PlaneGeometry(0.55, 0.42).translate(0, 0.21, 0);
  const b = a.clone().rotateY(Math.PI / 2);
  const tuft = mergeGeometries([a, b]);
  a.dispose(); b.dispose();
  const material = foliageMaterial(grassTexture(seed), { center: new THREE.Vector3(), swayAmount: 0.05, roughness: 0.9, upNormals: true });
  const grass = new THREE.InstancedMesh(tuft, material, spots.length);
  grass.name = 'grass';
  grass.receiveShadow = true;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  spots.forEach((p, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI);
    s.set(0.8 + rand() * 0.6, 0.7 + rand() * 0.8, 0.8 + rand() * 0.6);
    grass.setMatrixAt(i, m.compose(p, q, s));
  });
  grass.instanceMatrix.needsUpdate = true;
  grass.computeBoundingSphere();
  grass.raycast = () => {};
  grass.userData.update = (time) => { material.userData.uniforms.uTime.value = time; };
  return grass;
}

// Water ripples are a scrolling normal map; the sky reflection does most of the work.
function rippleNormalTexture(size = 128, seed = 9) {
  const rand = seededRandom(seed);
  // a smooth height field from a few sine waves, turned into normals
  const waves = Array.from({ length: 6 }, () => ({ kx: Math.round((rand() - 0.5) * 8), ky: Math.round((rand() - 0.5) * 8), p: rand() * 6.28, a: 0.5 + rand() }));
  const height = (x, y) => waves.reduce((h, w) => h + w.a * Math.sin(((w.kx * x + w.ky * y) / size) * Math.PI * 2 + w.p), 0);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = height(x + 1, y) - height(x - 1, y);
      const dy = height(x, y + 1) - height(x, y - 1);
      const n = new THREE.Vector3(-dx * 0.6, -dy * 0.6, 1).normalize();
      const i = (y * size + x) * 4;
      data[i] = (n.x * 0.5 + 0.5) * 255;
      data[i + 1] = (n.y * 0.5 + 0.5) * 255;
      data[i + 2] = (n.z * 0.5 + 0.5) * 255;
      data[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export function createWater(radius) {
  const normalMap = rippleNormalTexture();
  normalMap.repeat.setScalar(2);
  const material = new THREE.MeshStandardMaterial({
    color: 0x14261f, roughness: 0.06, metalness: 0, normalMap,
    normalScale: new THREE.Vector2(0.25, 0.25), envMapIntensity: 1.4,
  });
  const water = new THREE.Mesh(new THREE.CircleGeometry(radius, 40).rotateX(-Math.PI / 2), material);
  water.name = 'water';
  water.receiveShadow = true;
  water.userData.update = (time) => {
    normalMap.offset.set(time * 0.012, time * 0.008);
  };
  return water;
}

// One whole tree per card, for the distant forest.
export function treeCardTexture(leafImage, { seed = 1, size = 512, leaves = 340 } = {}) {
  const rand = seededRandom(seed);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.strokeStyle = '#2b2118';
  ctx.lineCap = 'round';
  const limb = (x, y, angle, length, width, depth) => {
    const x1 = x + Math.cos(angle) * length, y1 = y - Math.sin(angle) * length;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo((x + x1) / 2 + (rand() - 0.5) * length * 0.3, (y + y1) / 2, x1, y1);
    ctx.stroke();
    if (depth > 0) {
      limb(x1, y1, angle + 0.35 + rand() * 0.4, length * 0.7, width * 0.6, depth - 1);
      limb(x1, y1, angle - 0.35 - rand() * 0.4, length * 0.7, width * 0.6, depth - 1);
    }
  };
  limb(size / 2, size, Math.PI / 2 + (rand() - 0.5) * 0.15, size * 0.38, size * 0.045, 3);

  const sw = leafImage.width / 2, sh = leafImage.height;
  for (let i = 0; i < leaves; i++) {
    const layer = i / leaves;
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand());
    const x = size / 2 + Math.cos(a) * d * size * 0.44;
    const y = size * 0.36 + Math.sin(a) * d * size * 0.3;
    // lower leaves sit in the crown's own shade
    const shade = 0.4 + layer * 0.45 - Math.max(0, (y / size - 0.36)) * 0.6;
    const scale = (0.045 + rand() * 0.035) * size / sh;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rand() * Math.PI * 2);
    ctx.filter = `brightness(${shade.toFixed(2)}) saturate(0.85)`;
    ctx.drawImage(leafImage, 0, 0, sw, sh, (-sw * scale) / 2, -sh * scale / 2, sw * scale, sh * scale);
    ctx.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Rings of tree cards facing `center`; fog hides that they are flat. One draw call per texture.
export function createForest(texture, { center = new THREE.Vector3(), groundY = 0, rings, seed = 21 }) {
  const rand = seededRandom(seed);
  const total = rings.reduce((n, r) => n + r.count, 0);
  const card = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const material = foliageMaterial(texture, { center, swayAmount: 0.015, roughness: 0.9, upNormals: true });
  const forest = new THREE.InstancedMesh(card, material, total);
  forest.name = 'forest';
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  let i = 0;
  for (const ring of rings) {
    for (let k = 0; k < ring.count; k++, i++) {
      const a = ((k + rand() * 0.8) / ring.count) * Math.PI * 2;
      const r = THREE.MathUtils.lerp(ring.near, ring.far, rand());
      p.set(center.x + Math.cos(a) * r, groundY, center.z + Math.sin(a) * r);
      q.setFromAxisAngle(up, Math.atan2(center.x - p.x, center.z - p.z) + (rand() - 0.5) * 0.5);
      const h = THREE.MathUtils.lerp(ring.height[0], ring.height[1], rand());
      s.set(h * (0.8 + rand() * 0.4) * (rand() < 0.5 ? -1 : 1), h, 1);
      forest.setMatrixAt(i, m.compose(p, q, s));
    }
  }
  forest.instanceMatrix.needsUpdate = true;
  forest.computeBoundingSphere();
  forest.raycast = () => {};
  forest.userData.update = (time) => { material.userData.uniforms.uTime.value = time; };
  return forest;
}

export function vineTexture(leafImage, { seed = 3, width = 128, height = 512 } = {}) {
  const rand = seededRandom(seed);
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  const stemX = (y) => width / 2 + Math.sin(y / height * 7 + seed) * width * 0.12;
  ctx.strokeStyle = '#3d4a22';
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let y = 0; y <= height; y += 8) ctx.lineTo(stemX(y), y);
  ctx.stroke();
  const sw = leafImage.width / 2, sh = leafImage.height;
  for (let y = 10; y < height - 10; y += 16 + rand() * 12) {
    const side = rand() < 0.5 ? -1 : 1;
    const scale = (0.32 + rand() * 0.18) * width / sh;
    ctx.save();
    ctx.translate(stemX(y), y);
    // the strip is drawn upside down (see createVines), so leaves point up here to hang down in the room
    ctx.rotate(side * (0.6 + rand() * 0.5));
    ctx.filter = `brightness(${(0.6 + rand() * 0.4).toFixed(2)})`;
    ctx.drawImage(leafImage, 0, 0, sw, sh, (-sw * scale) / 2, -sh * scale, sw * scale, sh * scale);
    ctx.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// anchors: [{ x, y, z, length, rotY }]. The card hangs down from its anchor.
export function createVines(texture, anchors, { width = 0.32, seed = 8 } = {}) {
  const rand = seededRandom(seed);
  // Turned upside down so uv.y = 0 is at the anchor and the free end sways most.
  const card = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0).rotateZ(Math.PI);
  const material = foliageMaterial(texture, { center: new THREE.Vector3(), swayAmount: 0.06, upNormals: true });
  const vines = new THREE.InstancedMesh(card, material, anchors.length);
  vines.name = 'vines';
  vines.castShadow = true;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  anchors.forEach((a, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), a.rotY ?? rand() * Math.PI);
    s.set(width * (rand() < 0.5 ? -1 : 1), a.length, 1);
    vines.setMatrixAt(i, m.compose(p.set(a.x, a.y, a.z), q, s));
  });
  vines.instanceMatrix.needsUpdate = true;
  vines.computeBoundingSphere();
  vines.raycast = () => {};
  vines.userData.update = (time) => { material.userData.uniforms.uTime.value = time; };
  return vines;
}
