import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { buildRoom, ROOM, WINDOW } from './room.js';
import { loadProps, PROPS } from './props.js';
import { createControls, fovForAspect } from './controls.js';
import { createHud } from './hud.js';
import { addContactShadows, createLightShaft, createDust, flicker } from './effects.js';

// Phones and tablets get a lighter setup: lower resolution and shadow detail.
const isTouch = window.matchMedia('(pointer: coarse)').matches;

// ---------------------------------------------------------------------------
// Renderer, scene, camera
// ---------------------------------------------------------------------------
const container = document.getElementById('container');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, isTouch ? 1.5 : 2));
renderer.setSize(window.innerWidth, window.innerHeight);
// Tone mapping squeezes very bright light (the window, the sun patch) and
// deep shadow into the screen's range the way a camera or the eye would,
// instead of clipping it. That contrast range is a big part of "realistic".
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.2;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false; // the room is static: redraw shadows only when something moves
container.appendChild(renderer.domElement);
const canvas = renderer.domElement;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0806);
// Light haze: farther surfaces lose a little contrast, like in a real dusty room.
scene.fog = new THREE.FogExp2(0x1c140d, 0.045);

const camera = new THREE.PerspectiveCamera(fovForAspect(window.innerWidth / window.innerHeight), window.innerWidth / window.innerHeight, 0.05, 60);
camera.position.set(0.6, 1.55, 1.8);

const manager = new THREE.LoadingManager();
const textureLoader = new THREE.TextureLoader(manager);
const gltfLoader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

const hud = createHud(container, PROPS.filter((p) => p.find).map((p) => p.find));
manager.onProgress = (_url, loaded, total) => hud.setProgress(loaded / total);
manager.onError = (url) => console.error('Failed to load', url);

// ---------------------------------------------------------------------------
// Room and lights
// ---------------------------------------------------------------------------
const room = buildRoom(textureLoader, maxAnisotropy);
scene.add(room);

// Soft light from all directions: warm from above, dark earth below.
const sky = new THREE.HemisphereLight(0xffe2c0, 0x2e2115, 0.8);
scene.add(sky);

// Sunlight through the window: the only light that casts real shadows.
const windowCenter = new THREE.Vector3((WINDOW.x0 + WINDOW.x1) / 2, (WINDOW.y0 + WINDOW.y1) / 2, -ROOM.halfDepth);
const sunDirection = new THREE.Vector3(0.28, -0.6, 1).normalize();
const sun = new THREE.DirectionalLight(0xffd9a8, 3.6);
// The shadow camera must enclose the whole house (walls and roof included):
// anything outside its box counts as unshadowed, and the sun would shine
// straight through the walls there.
sun.target.position.set(0, 1.5, 0);
sun.position.copy(sun.target.position).addScaledVector(sunDirection, -12);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(isTouch ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -5.5, right: 5.5, top: 5.5, bottom: -5.5, near: 5, far: 20 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
sun.shadow.radius = 3;
scene.add(sun, sun.target);

// Light bouncing off the sunny patch on the floor (fake indirect light).
const floorHit = windowCenter.clone().addScaledVector(sunDirection, windowCenter.y / -sunDirection.y);
const bounce = new THREE.PointLight(0xffc78a, 1.6, 6, 2);
bounce.position.set(floorHit.x, 0.4, floorHit.z);
scene.add(bounce);

// Lantern light (placed once the lantern model has loaded).
const lanternLight = new THREE.PointLight(0xffa860, 1.1, 7, 2);
const LANTERN_INTENSITY = lanternLight.intensity;
scene.add(lanternLight);

const shaft = createLightShaft(WINDOW, -ROOM.halfDepth - ROOM.wallThickness / 2, sunDirection);
scene.add(shaft);
const dust = createDust(shaft, new THREE.Box3(new THREE.Vector3(-3, 0, -2.5), new THREE.Vector3(3, 2.6, 2.5)), isTouch ? 160 : 260);
scene.add(dust);

// ---------------------------------------------------------------------------
// Props, hidden items, controls
// ---------------------------------------------------------------------------
let props = [];
let items = []; // hidden item pivots that are still in the room
let contactShadows = new Map();
let controls = null;

const raycaster = new THREE.Raycaster();
raycaster.far = 25;
const ndc = new THREE.Vector2();

function rootProp(object) {
  while (object.parent && object.parent !== scene) object = object.parent;
  return object;
}

function pick(clientX, clientY) {
  ndc.set((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  return raycaster.intersectObjects([room, ...props], true)[0] ?? null;
}

function onTap(clientX, clientY) {
  const hit = pick(clientX, clientY);
  if (!hit) return;
  const prop = rootProp(hit.object);
  if (prop.userData.findName && !prop.userData.found) {
    collect(prop);
  } else if (hit.object.userData.walkable) {
    controls.walkTo(hit.point.x, hit.point.z);
  }
}

function collect(item) {
  item.userData.found = true;
  item.userData.fade = 0;
  item.userData.baseY = item.position.y;
  item.userData.baseScale = item.scale.x;
  item.userData.materials.forEach((m) => { m.transparent = true; });
  const blob = contactShadows.get(item);
  if (blob) blob.material = blob.material.clone(); // fade this one shadow only
  items = items.filter((other) => other !== item);
  hud.markFound(item.userData.findName);
  if (items.length === 0) hud.showSubmit();
}

const lanternGlow = new THREE.Sprite(new THREE.SpriteMaterial({
  map: (() => {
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
    return t;
  })(),
  blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
}));
lanternGlow.scale.setScalar(0.35);
lanternGlow.raycast = () => {};

// "Ready" means every file has downloaded AND the props are placed.
const filesLoaded = new Promise((resolve) => { manager.onLoad = resolve; });

const propsPlaced = loadProps(gltfLoader, scene).then((loaded) => {
  props = loaded;

  // Hidden items get their own copy of their materials so one can glow
  // on hover without lighting up every other object that shares it.
  for (const prop of props) {
    if (!prop.userData.findName) continue;
    const materials = [];
    prop.traverse((child) => {
      if (!child.isMesh) return;
      child.material = child.material.clone();
      materials.push(child.material);
    });
    Object.assign(prop.userData, { materials, hover: 0, found: false });
    items.push(prop);
  }

  // The lantern's light sits inside the lantern.
  const lantern = props.find((p) => p.name === 'lantern');
  const lanternBox = new THREE.Box3().setFromObject(lantern);
  const lanternCenter = lanternBox.getCenter(new THREE.Vector3());
  lanternCenter.y = lanternBox.min.y + (lanternBox.max.y - lanternBox.min.y) * 0.45;
  lanternLight.position.copy(lanternCenter);
  lanternGlow.position.copy(lanternCenter);
  scene.add(lanternGlow);

  contactShadows = addContactShadows(scene, props);

  // Furniture footprints you cannot walk through.
  const obstacles = [];
  const box = new THREE.Box3(), size = new THREE.Vector3(), center = new THREE.Vector3();
  for (const prop of props) {
    if (!prop.userData.onFloor) continue;
    box.setFromObject(prop).getSize(size);
    box.getCenter(center);
    const r = Math.max(size.x, size.z) / 2;
    if (r > 0.12) obstacles.push({ x: center.x, z: center.z, r: r * 0.85 });
  }
  room.traverse((child) => {
    if (child.userData.obstacleRadius) obstacles.push({ x: child.position.x, z: child.position.z, r: child.userData.obstacleRadius });
  });

  controls = createControls(camera, canvas, {
    bounds: { minX: -ROOM.halfWidth, maxX: ROOM.halfWidth, minZ: -ROOM.halfDepth, maxZ: ROOM.halfDepth },
    obstacles,
    onTap,
  });
  controls.lookAt(-0.4, 1.0, -2.5);

  if (new URLSearchParams(location.search).has('debug')) {
    window.__game = { THREE, scene, camera, controls, props, items: () => items, renderer };
  }
});

Promise.all([filesLoaded, propsPlaced]).then(() => {
  // Reflections: capture the finished room into an environment map, so
  // metal and varnish reflect this room instead of a generic studio.
  const pmrem = new THREE.PMREMGenerator(renderer);
  renderer.shadowMap.needsUpdate = true;
  scene.environment = pmrem.fromScene(scene, 0.03, 0.1, 30, { position: new THREE.Vector3(0, 1.5, 0) }).texture;
  scene.environmentIntensity = 0.5;
  pmrem.dispose();
  renderer.shadowMap.needsUpdate = true;
  hud.setLoaded();
}).catch((err) => console.error(err));

// ---------------------------------------------------------------------------
// Hover (mouse only)
// ---------------------------------------------------------------------------
let mouse = null;
canvas.addEventListener('pointermove', (e) => {
  mouse = e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY } : null;
});
canvas.addEventListener('pointerleave', () => { mouse = null; });

function hoveredItem() {
  if (!mouse || !controls || controls.state.dragging) return null;
  const hit = pick(mouse.x, mouse.y);
  if (!hit) return null;
  const prop = rootProp(hit.object);
  return prop.userData.findName && !prop.userData.found ? prop : null;
}

// ---------------------------------------------------------------------------
// Loop
// ---------------------------------------------------------------------------
const glowColor = new THREE.Color(0xffa040);
let lastNow = performance.now();

renderer.setAnimationLoop((now) => {
  const dt = Math.min((now - lastNow) / 1000, 0.1);
  lastNow = now;
  const time = now / 1000;

  if (controls) controls.update(dt);

  const hovered = hoveredItem();
  canvas.style.cursor = hovered ? 'pointer' : (controls?.state.dragging ? 'grabbing' : 'grab');

  let shadowsDirty = false;
  for (const prop of props) {
    const data = prop.userData;
    if (!data.materials || !prop.parent) continue;
    if (data.found) {
      // Collected: float up, grow a little and fade out.
      data.fade = Math.min(1, data.fade + dt * 1.8);
      prop.position.y = data.baseY + data.fade * 0.3;
      prop.scale.setScalar(data.baseScale * (1 + 0.25 * data.fade));
      for (const m of data.materials) {
        m.opacity = 1 - data.fade;
        m.emissive.copy(glowColor);
        m.emissiveIntensity = 0.8 * (1 - data.fade);
      }
      const blob = contactShadows.get(prop);
      if (blob) blob.material.opacity = 1 - data.fade;
      shadowsDirty = true;
      if (data.fade >= 1) {
        scene.remove(prop);
        if (blob) scene.remove(blob);
      }
      continue;
    }
    // Hover glow eases in and out.
    data.hover += ((prop === hovered ? 1 : 0) - data.hover) * Math.min(1, dt * 10);
    for (const m of data.materials) {
      m.emissive.copy(glowColor);
      m.emissiveIntensity = data.hover * 0.45;
    }
  }
  if (shadowsDirty) renderer.shadowMap.needsUpdate = true;

  flicker(lanternLight, LANTERN_INTENSITY, time);
  lanternGlow.material.opacity = lanternLight.intensity / LANTERN_INTENSITY;
  dust.userData.update(time);

  renderer.render(scene, camera);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  controls?.onResize();
});
