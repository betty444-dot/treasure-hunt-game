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

// Contact shadows: a soft dark patch under each object standing on the floor.
// The sun's shadow map only covers what the window light hits, and the lamp
// and sky light cast no shadows at all, so without these the furniture would
// look like it hovers. Darkening right where an object meets the floor is
// the cue the eye uses to decide that it is touching the ground.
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

// A visible beam of sunlight from the window to the floor. It is an open
// box (four sides, no caps) stretched along the sun's direction, drawn with
// additive blending and fading out along its length. Real light shafts come
// from dust in the air scattering light; this fakes the look cheaply.
export function createLightShaft(windowRect, wallZ, sunDirection) {
  const { x0, x1, y0, y1 } = windowRect;
  const corners = [
    new THREE.Vector3(x0, y0, wallZ), new THREE.Vector3(x1, y0, wallZ),
    new THREE.Vector3(x1, y1, wallZ), new THREE.Vector3(x0, y1, wallZ),
  ];
  // Extend each corner along the light until it reaches the floor.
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
  // Brightness also depends on the viewing angle: looking straight through a
  // side means looking through a lot of lit air, while a side seen edge-on is
  // the thin rim of the beam. Fading by that angle gives the beam soft edges
  // instead of the hard outline of a glowing box.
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

// Dust motes: most float inside the light shaft (where real dust is
// visible), a few drift around the room. Being small, bright and at many
// different distances, they add parallax as you move.
export function createDust(shaft, roomBox, count = 260) {
  const { corners, far } = shaft.userData;
  const positions = new Float32Array(count * 3);
  const speeds = new Float32Array(count);
  const p = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    if (i < count * 0.75) {
      // random point inside the shaft: blend across the window, then along the beam
      const u = Math.random(), v = Math.random(), t = Math.random() * 0.9;
      p.lerpVectors(corners[0], corners[1], u).lerp(q.lerpVectors(corners[3], corners[2], u), v);
      q.lerpVectors(far[0], far[1], u).lerp(new THREE.Vector3().lerpVectors(far[3], far[2], u), v);
      p.lerp(q, t);
    } else {
      p.set(
        THREE.MathUtils.lerp(roomBox.min.x, roomBox.max.x, Math.random()),
        THREE.MathUtils.lerp(0.3, 2.4, Math.random()),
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
    size: 0.012, map: radialTexture('rgba(255,236,200,1)', 'rgba(255,236,200,0)'),
    transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  points.raycast = () => {};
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

// Candle-like flicker: a few slow sine waves plus a little noise.
export function flicker(light, baseIntensity, time) {
  const f = 0.85
    + Math.sin(time * 7.3) * 0.05
    + Math.sin(time * 13.1 + 1.3) * 0.04
    + Math.sin(time * 2.1) * 0.05
    + (Math.random() - 0.5) * 0.04;
  light.intensity = baseIntensity * f;
}
