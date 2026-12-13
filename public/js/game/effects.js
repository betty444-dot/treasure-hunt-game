import * as THREE from 'three';

function radialTexture(inner, outer) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// The sun shadow map misses most floor props and the lamp casts none, so without these props look like they float.
export function addContactShadows(scene, props) {
  const texture = radialTexture('rgba(0,0,0,0.85)', 'rgba(0,0,0,0)');
  const material = new THREE.MeshBasicMaterial({
    map: texture, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2,
  });
  const box = new THREE.Box3();
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  const shadows = new Map();
  for (const prop of props) {
    if (!prop.userData.onFloor) continue;
    box.setFromObject(prop).getSize(size);
    box.getCenter(center);
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material);
    blob.scale.set(size.x * 1.35 + 0.1, 1, size.z * 1.35 + 0.1);
    blob.position.set(center.x, 0.006, center.z);
    blob.raycast = () => {};
    blob.renderOrder = -1;
    scene.add(blob);
    shadows.set(prop, blob);
  }
  return shadows;
}

// Fake sunbeam: an open box along the sun direction, additive, fading along its length.
export function createLightShaft(windowRect, wallZ, sunDirection) {
  const { x0, x1, y0, y1 } = windowRect;
  const corners = [
    new THREE.Vector3(x0, y0, wallZ), new THREE.Vector3(x1, y0, wallZ),
    new THREE.Vector3(x1, y1, wallZ), new THREE.Vector3(x0, y1, wallZ),
  ];
  const dir = sunDirection.clone().normalize();
  const far = corners.map((c) => c.clone().addScaledVector(dir, Math.min(6, (c.y - 0.01) / -dir.y)));

  const positions = [];
  const colors = [];
  const nearColor = new THREE.Color(0.075, 0.06, 0.04);
  const farColor = new THREE.Color(0, 0, 0);
  for (let i = 0; i < 4; i++) {
    const a = corners[i], b = corners[(i + 1) % 4], fa = far[i], fb = far[(i + 1) % 4];
    for (const [p, col] of [[a, nearColor], [b, nearColor], [fb, farColor], [a, nearColor], [fb, farColor], [fa, farColor]]) {
      positions.push(p.x, p.y, p.z);
      colors.push(col.r, col.g, col.b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  // Fading by view angle gives soft edges instead of a glowing box outline.
  const shaft = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      varying vec3 vColor;
      varying float vFacing;
      void main() {
        vColor = color;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vec3 n = normalize(mat3(modelMatrix) * normal);
        vec3 toCamera = normalize(cameraPosition - worldPos.xyz);
        vFacing = abs(dot(n, toCamera));
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vFacing;
      void main() {
        gl_FragColor = vec4(vColor * vFacing * vFacing, 1.0);
      }`,
    vertexColors: true, transparent: true, blending: THREE.AdditiveBlending,
    depthWrite: false, side: THREE.DoubleSide,
  }));
  shaft.name = 'lightShaft';
  shaft.raycast = () => {};
  shaft.userData = { corners, far };
  return shaft;
}

// Most motes float in the shaft; with no shaft (outdoors) they all drift inside roomBox.
export function createDust(shaft, roomBox, count = 260, { color = '255,236,200', size = 0.012, opacity = 0.8, yRange = [0.3, 2.4] } = {}) {
  const { corners, far } = shaft?.userData ?? {};
  const inShaft = shaft ? 0.75 : 0;
  const positions = new Float32Array(count * 3);
  const speeds = new Float32Array(count);
  const p = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    if (i < count * inShaft) {
      // across the window opening, then along the beam
      const u = Math.random(), v = Math.random(), t = Math.random() * 0.9;
      p.lerpVectors(corners[0], corners[1], u).lerp(q.lerpVectors(corners[3], corners[2], u), v);
      q.lerpVectors(far[0], far[1], u).lerp(new THREE.Vector3().lerpVectors(far[3], far[2], u), v);
      p.lerp(q, t);
    } else {
      p.set(
        THREE.MathUtils.lerp(roomBox.min.x, roomBox.max.x, Math.random()),
        THREE.MathUtils.lerp(yRange[0], yRange[1], Math.random()),
        THREE.MathUtils.lerp(roomBox.min.z, roomBox.max.z, Math.random())
      );
    }
    positions.set([p.x, p.y, p.z], i * 3);
    speeds[i] = 0.5 + Math.random();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const base = positions.slice();
  const points = new THREE.Points(geometry, new THREE.PointsMaterial({
    size, map: radialTexture(`rgba(${color},1)`, `rgba(${color},0)`),
    transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  points.raycast = () => {};
  points.name = 'dust';
  points.userData.update = (time) => {
    const arr = geometry.attributes.position.array;
    for (let i = 0; i < count; i++) {
      const s = speeds[i], k = i * 3;
      arr[k] = base[k] + Math.sin(time * 0.13 * s + i) * 0.06;
      arr[k + 1] = base[k + 1] + Math.sin(time * 0.07 * s + i * 1.7) * 0.08;
      arr[k + 2] = base[k + 2] + Math.cos(time * 0.11 * s + i * 0.5) * 0.06;
    }
    geometry.attributes.position.needsUpdate = true;
  };
  return points;
}

export function flicker(light, baseIntensity, time) {
  const f = 0.85
    + Math.sin(time * 7.3) * 0.05
    + Math.sin(time * 13.1 + 1.3) * 0.04
    + Math.sin(time * 2.1) * 0.05
    + (Math.random() - 0.5) * 0.04;
  light.intensity = baseIntensity * f;
}

// Brightness rides on vertex colors: with additive blending, black is invisible.
export function createFireflies(box, count = 60, { size = 0.06 } = {}) {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const base = new Float32Array(count * 3);
  const phase = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    base[i * 3] = THREE.MathUtils.lerp(box.min.x, box.max.x, Math.random());
    base[i * 3 + 1] = THREE.MathUtils.lerp(box.min.y, box.max.y, Math.random());
    base[i * 3 + 2] = THREE.MathUtils.lerp(box.min.z, box.max.z, Math.random());
    phase[i] = Math.random() * 100;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const points = new THREE.Points(geometry, new THREE.PointsMaterial({
    size, map: radialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)'), vertexColors: true,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  }));
  points.name = 'fireflies';
  points.raycast = () => {};
  points.frustumCulled = false;
  points.userData.update = (time) => {
    for (let i = 0; i < count; i++) {
      const k = i * 3, t = time + phase[i];
      positions[k] = base[k] + Math.sin(t * 0.31) * 0.6 + Math.sin(t * 0.9) * 0.12;
      positions[k + 1] = base[k + 1] + Math.sin(t * 0.23 + 1.1) * 0.35;
      positions[k + 2] = base[k + 2] + Math.cos(t * 0.27) * 0.6;
      // short glows with long dark gaps
      const glow = Math.pow(Math.max(0, Math.sin(t * 0.8)), 6);
      colors[k] = 0.75 * glow; colors[k + 1] = 1.0 * glow; colors[k + 2] = 0.35 * glow;
    }
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.color.needsUpdate = true;
  };
  return points;
}

function mistTexture(size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  // each blob is also drawn one tile over in every direction, so the texture repeats without seams
  for (let i = 0; i < 40; i++) {
    const x = Math.random() * size, y = Math.random() * size, r = size * (0.1 + Math.random() * 0.25);
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
      const g = ctx.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
      g.addColorStop(0, 'rgba(255,255,255,0.22)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// Ground mist: stacked horizontal sheets with a drifting cloud texture.
export function createMist({ size = 60, heights = [0.1, 0.45, 0.8], color = 0xb7d0cf, opacity = 0.55, center = new THREE.Vector3() } = {}) {
  const group = new THREE.Group();
  group.name = 'mist';
  const sheets = heights.map((y, i) => {
    const map = mistTexture();
    map.repeat.setScalar(size / 12);
    const sheet = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map, color, transparent: true, opacity: opacity * (1 - i * 0.25), depthWrite: false }),
    );
    sheet.position.set(center.x, center.y + y, center.z);
    sheet.raycast = () => {};
    group.add(sheet);
    return map;
  });
  group.userData.update = (time) => {
    sheets.forEach((map, i) => map.offset.set(time * (0.004 + i * 0.002), time * 0.002 * (i - 1)));
  };
  return group;
}

export function glowSprite() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,200,120,1)');
  g.addColorStop(0.3, 'rgba(255,140,50,0.35)');
  g.addColorStop(1, 'rgba(255,120,40,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  sprite.scale.setScalar(0.35);
  sprite.raycast = () => {};
  return sprite;
}
