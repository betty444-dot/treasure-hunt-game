import * as THREE from 'three';
import { createItems } from './items.js';

// ---------------------------------------------------------------------------
// Room geometry
// bg13.png is a 2740×380 strip (four flat renders side by side), not a 2:1
// equirectangular image. Wrapping it on a sphere stretched it about 3.6× tall.
// A cylinder whose height:circumference matches 380:2740 keeps its proportions.
// ---------------------------------------------------------------------------
const ROOM_TEXTURE = 'bg13.png';
const ROOM_RADIUS = 870;
const ROOM_HEIGHT = 2 * Math.PI * ROOM_RADIUS * (380 / 2740); // ≈ 758
// Vertical angle from the horizon to the top (or bottom) edge of the strip.
const HALF_BAND_DEG = THREE.MathUtils.radToDeg(Math.atan(ROOM_HEIGHT / 2 / ROOM_RADIUS)); // ≈ 23.5°

// Field of view limits (vertical, degrees). On landscape screens the maximum
// keeps the top and bottom of the screen inside the picture. On tall (portrait)
// screens that would leave only ~20° horizontally, so the maximum is raised
// until at least MIN_HFOV_DEG is visible; the area above and below the picture
// is then covered by the dark fade bands from createEdgeFades().
const FOV_MIN = 24;
const BAND_FOV = Math.floor(HALF_BAND_DEG * 2) - 1; // ≈ 46
const MIN_HFOV_DEG = 60;

function fovLimitForAspect(aspect) {
  const neededForWidth = THREE.MathUtils.radToDeg(
    2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(MIN_HFOV_DEG) / 2) / aspect)
  );
  return Math.min(100, Math.max(BAND_FOV, neededForWidth));
}
let FOV_MAX = fovLimitForAspect(window.innerWidth / window.innerHeight);
const FOV_START = FOV_MAX - 2;

const DAMPING = 8; // higher = snappier, lower = floatier
const TAP_SLOP_PX = 6; // pointer travel below this counts as a click, not a drag

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------
const container = document.getElementById('container');

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x0b0806);
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(FOV_START, window.innerWidth / window.innerHeight, 1, 3000);

const manager = new THREE.LoadingManager();
const loader = new THREE.TextureLoader(manager);
const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

// Room: an open cylinder, flipped so its faces point inward.
const roomTexture = loader.load(ROOM_TEXTURE);
roomTexture.colorSpace = THREE.SRGBColorSpace;
roomTexture.anisotropy = maxAnisotropy;
const roomGeometry = new THREE.CylinderGeometry(ROOM_RADIUS, ROOM_RADIUS, ROOM_HEIGHT, 128, 1, true);
roomGeometry.scale(-1, 1, 1);
const room = new THREE.Mesh(roomGeometry, new THREE.MeshBasicMaterial({ map: roomTexture }));
room.name = 'backGround';
scene.add(room);

scene.add(createEdgeFades());

const items = createItems(scene, loader, maxAnisotropy);
let remaining = items.slice();

scene.add(createDust());

// ---------------------------------------------------------------------------
// HUD: score, item list, loading screen
// ---------------------------------------------------------------------------
let score = 0;
localStorage.setItem('gameScore', '0');

const scoreDisplay = document.createElement('div');
scoreDisplay.id = 'scoreDisplay';
scoreDisplay.textContent = 'Score: 0';
container.appendChild(scoreDisplay);

const itemList = document.createElement('div');
itemList.id = 'containerItems';
const listEntries = new Map();
for (const item of items) {
  const entry = document.createElement('div');
  entry.className = 'item-entry';
  entry.textContent = item.name;
  itemList.appendChild(entry);
  listEntries.set(item, entry);
}
container.appendChild(itemList);

const loadingText = document.getElementById('loadingProgress');
manager.onProgress = (_url, loaded, total) => {
  if (loadingText) loadingText.textContent = Math.round((loaded / total) * 100) + '%';
};
manager.onError = (url) => console.error('Failed to load', url);
manager.onLoad = () => document.body.classList.add('loaded');

// ---------------------------------------------------------------------------
// Camera look: drag (mouse or touch), pinch, wheel, arrow keys.
// Input sets *target* angles; the loop eases the real angles toward them.
// ---------------------------------------------------------------------------
let lon = 0, lat = 0, fov = FOV_START;
let lonTarget = 0, latTarget = 0, fovTarget = FOV_START;

const pointers = new Map(); // pointerId -> {x, y}
let drag = null; // {x, y, lon, lat, moved}
let pinch = null; // {distance, fov}
const mouse = new THREE.Vector2();
let mouseActive = false;
const raycaster = new THREE.Raycaster();
const canvas = renderer.domElement;

function pinchDistance() {
  const [a, b] = [...pointers.values()];
  return Math.hypot(a.x - b.x, a.y - b.y);
}

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) {
    drag = { x: e.clientX, y: e.clientY, lon: lonTarget, lat: latTarget, moved: false };
  } else if (pointers.size === 2) {
    drag = null;
    pinch = { distance: pinchDistance(), fov: fovTarget };
  }
});

canvas.addEventListener('pointermove', (e) => {
  mouseActive = e.pointerType === 'mouse';
  mouse.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (pinch && pointers.size === 2) {
    fovTarget = THREE.MathUtils.clamp(pinch.fov * (pinch.distance / pinchDistance()), FOV_MIN, FOV_MAX);
  } else if (drag) {
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > TAP_SLOP_PX) drag.moved = true;
    // Degrees per pixel = vertical FOV / screen height, so the picture
    // stays under your finger while you drag.
    const degPerPx = camera.fov / window.innerHeight;
    lonTarget = drag.lon - dx * degPerPx;
    latTarget = drag.lat + dy * degPerPx;
  }
});

function endPointer(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  if (e.type === 'pointerup' && drag && !drag.moved && !pinch) {
    trySelect(e.clientX, e.clientY);
  }
  if (pointers.size < 2) pinch = null;
  drag = null;
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('pointerleave', () => { mouseActive = false; });

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  fovTarget = THREE.MathUtils.clamp(fovTarget + e.deltaY * 0.03, FOV_MIN, FOV_MAX);
}, { passive: false });

window.addEventListener('keydown', (e) => {
  const step = 10;
  if (e.key === 'ArrowLeft') lonTarget -= step;
  else if (e.key === 'ArrowRight') lonTarget += step;
  else if (e.key === 'ArrowUp') latTarget += step;
  else if (e.key === 'ArrowDown') latTarget -= step;
  else return;
  e.preventDefault();
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  FOV_MAX = fovLimitForAspect(camera.aspect);
  fovTarget = Math.min(fovTarget, FOV_MAX);
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------------------------------------------------------------------------
// Finding items
// ---------------------------------------------------------------------------
function pickItem(ndc) {
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObjects(remaining, false)[0];
  return hit ? hit.object : null;
}

function trySelect(clientX, clientY) {
  const ndc = new THREE.Vector2((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
  const item = pickItem(ndc);
  if (!item) return;

  item.userData.found = true;
  remaining = remaining.filter((other) => other !== item);
  score += 1;
  localStorage.setItem('gameScore', String(score));
  scoreDisplay.textContent = 'Score: ' + score;
  listEntries.get(item).classList.add('found');

  if (remaining.length === 0) showSubmitButton();
}

function showSubmitButton() {
  if (document.getElementById('submitScoreButton')) return;
  const button = document.createElement('button');
  button.id = 'submitScoreButton';
  button.textContent = 'Submit Your Score';
  button.addEventListener('click', () => { window.location.href = '/score'; });
  container.appendChild(button);
}

// ---------------------------------------------------------------------------
// Edge fades: dark bands above and below the picture. They overlap the
// picture's top and bottom edges with a transparent-to-black gradient, so on
// tall screens the room dissolves into a dark ceiling and floor instead of
// ending at a hard line.
// ---------------------------------------------------------------------------
function createEdgeFades() {
  const overlap = ROOM_HEIGHT * 0.12; // how far the fade reaches into the picture
  const extent = ROOM_RADIUS * 2.5; // tall enough to cover a 100° view
  const fadeShare = overlap / (overlap + extent);

  const gradientCanvas = document.createElement('canvas');
  gradientCanvas.width = 4;
  gradientCanvas.height = 256;
  const ctx = gradientCanvas.getContext('2d');
  // Canvas top (y=0) maps to the band's outer end, bottom to the picture edge.
  const gradient = ctx.createLinearGradient(0, 256, 0, 0);
  gradient.addColorStop(0, 'rgba(11,8,6,0)');
  gradient.addColorStop(fadeShare, 'rgba(11,8,6,1)');
  gradient.addColorStop(1, 'rgba(11,8,6,1)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 4, 256);
  const texture = new THREE.CanvasTexture(gradientCanvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  const group = new THREE.Group();
  for (const sign of [1, -1]) {
    const height = overlap + extent;
    const geometry = new THREE.CylinderGeometry(ROOM_RADIUS - 2, ROOM_RADIUS - 2, height, 64, 1, true);
    geometry.scale(-1, 1, 1);
    const band = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false })
    );
    if (sign === -1) band.rotation.x = Math.PI; // flip so the fade faces the picture
    band.position.y = sign * (ROOM_HEIGHT / 2 - overlap + height / 2);
    band.raycast = () => {};
    group.add(band);
  }
  // Solid caps so nothing shows straight up or down.
  for (const sign of [1, -1]) {
    const cap = new THREE.Mesh(
      new THREE.CircleGeometry(ROOM_RADIUS, 64),
      new THREE.MeshBasicMaterial({ color: 0x0b0806, side: THREE.DoubleSide })
    );
    cap.rotation.x = Math.PI / 2;
    cap.position.y = sign * (ROOM_HEIGHT / 2 - overlap + overlap + extent);
    cap.raycast = () => {};
    group.add(cap);
  }
  return group;
}

// ---------------------------------------------------------------------------
// Dust: a few hundred faint motes floating between you and the walls.
// They move on their own, independent of the wall picture, which hints that
// there is air (and distance) between you and the room.
// ---------------------------------------------------------------------------
function createDust() {
  const count = 350;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const r = THREE.MathUtils.randFloat(80, 600);
    const a = Math.random() * Math.PI * 2;
    positions[i * 3] = Math.cos(a) * r;
    positions[i * 3 + 1] = THREE.MathUtils.randFloatSpread(ROOM_HEIGHT * 0.9);
    positions[i * 3 + 2] = Math.sin(a) * r;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const dot = document.createElement('canvas');
  dot.width = dot.height = 32;
  const ctx = dot.getContext('2d');
  const gradient = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  gradient.addColorStop(0, 'rgba(255,230,190,1)');
  gradient.addColorStop(1, 'rgba(255,230,190,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 32, 32);

  const material = new THREE.PointsMaterial({
    size: 3,
    map: new THREE.CanvasTexture(dot),
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'dust';
  points.raycast = () => {};
  return points;
}

// ---------------------------------------------------------------------------
// One loop, one render per frame.
// ---------------------------------------------------------------------------
const dust = scene.getObjectByName('dust');
const lookTarget = new THREE.Vector3();
let lastTime = performance.now();

renderer.setAnimationLoop((now) => {
  const dt = Math.min((now - lastTime) / 1000, 0.1);
  lastTime = now;
  const ease = 1 - Math.exp(-DAMPING * dt);

  // Zoom, then clamp vertical look so the view never leaves the picture.
  fov += (fovTarget - fov) * ease;
  const maxLat = Math.max(0, HALF_BAND_DEG - fov / 2);
  latTarget = THREE.MathUtils.clamp(latTarget, -maxLat, maxLat);
  lon += (lonTarget - lon) * ease;
  lat += (latTarget - lat) * ease;
  lat = THREE.MathUtils.clamp(lat, -maxLat, maxLat);

  if (Math.abs(camera.fov - fov) > 1e-3) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
  const phi = THREE.MathUtils.degToRad(90 - lat);
  const theta = THREE.MathUtils.degToRad(lon);
  lookTarget.set(
    Math.sin(phi) * Math.cos(theta),
    Math.cos(phi),
    Math.sin(phi) * Math.sin(theta)
  );
  camera.lookAt(lookTarget);

  // Hover (mouse only): glow and grow slightly.
  const hovered = mouseActive && !drag ? pickItem(mouse) : null;
  canvas.style.cursor = hovered ? 'pointer' : (drag ? 'grabbing' : 'grab');

  for (const item of items) {
    const data = item.userData;
    if (!item.visible) continue;
    if (data.found) {
      data.fade = Math.min(1, data.fade + dt * 3);
      item.scale.copy(data.baseScale).multiplyScalar(1 + 0.4 * data.fade);
      item.material.opacity = 1 - data.fade;
      data.glow.material.opacity = (1 - data.fade) * 0.9;
      if (data.fade >= 1) item.visible = false;
      continue;
    }
    data.hover += ((item === hovered ? 1 : 0) - data.hover) * Math.min(1, dt * 12);
    item.scale.copy(data.baseScale).multiplyScalar(1 + 0.06 * data.hover);
    data.glow.material.opacity = data.hover * 0.85;
  }

  dust.rotation.y += dt * 0.004;
  dust.position.y = Math.sin(now * 0.0002) * 6;

  renderer.render(scene, camera);
});
