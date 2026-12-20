import * as THREE from 'three';
import { createControls, fovForAspect } from './controls.js';
import { createHud } from './hud.js';
import { createTimer } from './timer.js';
import { createInteraction } from './interaction.js';
import { createWorld, ROOM_MODULES } from './world.js';

// Entry point: renderer, HUD, timer, controls and the room manager.

const params = new URLSearchParams(location.search);
const debug = params.has('debug');

// Coarse pointer is the phone/tablet signal for lighter settings.
const isTouch = window.matchMedia('(pointer: coarse)').matches;

const container = document.getElementById('container');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, isTouch ? 1.5 : 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false; // set needsUpdate when something that casts a shadow moves
container.appendChild(renderer.domElement);
const canvas = renderer.domElement;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(fovForAspect(window.innerWidth / window.innerHeight), window.innerWidth / window.innerHeight, 0.05, 80);

// All room modules load now for the item total; their models still load per room.
const roomDefs = await Promise.all(Object.values(ROOM_MODULES).map(async (load) => (await load()).default));
const hud = createHud(container, roomDefs.map((d) => ({ id: d.id, title: d.title, items: d.items })));

const timer = createTimer({
  seconds: debug && params.has('timer') ? Number(params.get('timer')) : 180,
  label: document.getElementById('timeLeft'),
  onDone() {
    document.getElementById('popupButton')?.classList.add('show');
    alert('Time Over!');
  },
});

let world = null;
const controls = createControls(camera, canvas, {
  bounds: { minX: -1, maxX: 1, minZ: -1, maxZ: 1 }, // replaced by each room
  onTap: (x, y) => world?.tap(x, y),
});
controls.state.enabled = false; // until Start is pressed
const interaction = createInteraction({ camera, canvas, controls });

world = createWorld({
  renderer, scene, camera, controls, hud, interaction, timer, isTouch,
  onAllFound: () => hud.showSubmit(),
});

const music = document.getElementById('bgMusic');
const startRoom = debug && ROOM_MODULES[params.get('room')] ? params.get('room') : 'house';

world.enter(startRoom).then(async () => {
  controls.state.enabled = false;
  await hud.ready();
  controls.state.enabled = true;
  timer.start();
  // The Start click counts as a user gesture, so autoplay is allowed.
  music.volume = 0.6;
  music.play().catch(() => {});
}).catch((err) => console.error(err));

if (debug) {
  window.__game = { THREE, scene, camera, controls, renderer, world, timer, hud, items: () => world.current?.items ?? [] };
}

let lastNow = performance.now();

renderer.setAnimationLoop((now) => {
  const dt = Math.min((now - lastNow) / 1000, 0.1);
  lastNow = now;
  const time = now / 1000;

  controls.update(dt);
  world.update(dt, time);
  if (interaction.update(dt)) renderer.shadowMap.needsUpdate = true;

  renderer.render(scene, camera);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  controls.onResize();
});
