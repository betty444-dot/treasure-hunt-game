import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyBoxUV, surfaceMaterial, stoneWallMaterial, mesh, kenteTexture, mudclothTexture, clothMaterial, mesobTexture, reliefTextures } from '../materials.js';
import { createLightShaft, createDust, flicker, glowSprite } from '../effects.js';

// The terracotta hall: stone walls, carved relief panels and a coffee-ceremony corner. Meters; north is -z.

const W = 4; // half width (x)
const D = 3; // half depth (z)
const H = 3.6;
const T = 0.35; // wall thickness
const WINDOWS = [-1.9, 1.9].map((x) => ({ x0: x - 0.55, x1: x + 0.55, y0: 0.9, y1: 2.7 })); // in the north wall
const DOOR = { x0: -0.6, x1: 0.6, h: 2.45 }; // in the south wall, to the courtyard
const COFFEE = { x: -2.7, z: 0.5 }; // center of the grass mat
const CHANDELIER = { x: 0, z: 0.2 };
// Steep enough that both patches land mid-room.
const SUN_DIRECTION = new THREE.Vector3(0.2, -0.8, 1).normalize();

const box = (w, h, d, material, tile, name) => mesh(applyBoxUV(new THREE.BoxGeometry(w, h, d), tile), material, { name });

function rect(x0, y0, x1, y1) {
  const s = new THREE.Shape();
  s.moveTo(x0, y0); s.lineTo(x1, y0); s.lineTo(x1, y1); s.lineTo(x0, y1); s.closePath();
  return s;
}

function archPath(x0, x1, y0, top) {
  const r = (x1 - x0) / 2;
  const p = new THREE.Path();
  p.moveTo(x0, y0);
  p.lineTo(x1, y0);
  p.lineTo(x1, top - r);
  p.absarc((x0 + x1) / 2, top - r, r, 0, Math.PI, false);
  p.lineTo(x0, y0);
  return p;
}

function wallMesh(shape, material) {
  const g = applyBoxUV(new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false, curveSegments: 12 }), 2);
  return mesh(g, material, { name: 'wall' });
}

function frame(group, material, w, h, depth, thickness = 0.06) {
  for (const [fw, fh, x, y] of [[w + 2 * thickness, thickness, 0, (h + thickness) / 2], [w + 2 * thickness, thickness, 0, -(h + thickness) / 2], [thickness, h, -(w + thickness) / 2, 0], [thickness, h, (w + thickness) / 2, 0]]) {
    const part = box(fw, fh, depth, material, 0.6, 'beam');
    part.position.set(x, y, 0);
    group.add(part);
  }
}

function buildArchitecture(loader, aniso) {
  const group = new THREE.Group();
  const stone = stoneWallMaterial(loader, aniso);
  const floorTiles = surfaceMaterial(loader, 'terracotta_floor_tiles', aniso, { color: 0xe0c0a8 });
  const planks = surfaceMaterial(loader, 'dark_wooden_planks', aniso, { color: 0x9a8070 });
  const wood = surfaceMaterial(loader, 'rough_wood', aniso, { color: 0x6e5240 });
  const doorWood = surfaceMaterial(loader, 'wood_shutter', aniso, { color: 0xb07e58 });
  const relief = new THREE.MeshStandardMaterial({ ...reliefTextures(), roughness: 0.85 });

  const floor = mesh(applyBoxUV(new THREE.PlaneGeometry(2 * W, 2 * D).rotateX(-Math.PI / 2), 1.6), floorTiles, { cast: false, name: 'floor' });
  floor.userData.walkable = true;
  group.add(floor);

  const north = rect(-W - T, 0, W + T, H + 0.05);
  WINDOWS.forEach((w) => north.holes.push(archPath(w.x0, w.x1, w.y0, w.y1)));
  const northWall = wallMesh(north, stone);
  northWall.position.z = -D - T;
  const south = rect(-W - T, 0, W + T, H + 0.05);
  south.holes.push(archPath(DOOR.x0, DOOR.x1, 0, DOOR.h));
  const southWall = wallMesh(south, stone);
  southWall.position.z = D;
  const west = wallMesh(rect(-D, 0, D, H + 0.05), stone);
  west.rotation.y = -Math.PI / 2; // local x -> world z, extrusion -> world -x
  west.position.x = -W;
  const east = wallMesh(rect(-D, 0, D, H + 0.05), stone);
  east.rotation.y = Math.PI / 2; // extrusion -> world +x
  east.position.x = W;
  group.add(northWall, southWall, west, east);

  const ceiling = box(2 * W + 2 * T, 0.12, 2 * D + 2 * T, planks, 1.5, 'ceiling');
  ceiling.position.y = H + 0.06;
  group.add(ceiling);
  for (let i = 0; i < 6; i++) {
    const beam = box(0.2, 0.24, 2 * D, wood, 0.8, 'beam');
    beam.position.set(-W + 0.6 + i * ((2 * W - 1.2) / 5), H - 0.12, 0);
    group.add(beam);
  }
  const wallPlate = (z) => {
    const plate = box(2 * W, 0.16, 0.12, wood, 0.8, 'beam');
    plate.position.set(0, H - 0.08, z);
    return plate;
  };
  group.add(wallPlate(-D + 0.06), wallPlate(D - 0.06));

  for (const w of WINDOWS) {
    const cx = (w.x0 + w.x1) / 2, width = w.x1 - w.x0;
    const sill = box(width + 0.2, 0.04, T + 0.12, wood, 0.6, 'beam');
    sill.position.set(cx, w.y0 + 0.02 - 0.04, -D - T / 2 + 0.06);
    const mullion = box(0.05, w.y1 - w.y0, 0.05, wood, 0.6, 'beam');
    mullion.position.set(cx, (w.y0 + w.y1) / 2, -D - T / 2);
    const transom = box(width, 0.05, 0.05, wood, 0.6, 'beam');
    transom.position.set(cx, w.y1 - width / 2, -D - T / 2);
    group.add(sill, mullion, transom);
  }

  const doorWidth = DOOR.x1 - DOOR.x0;
  const doorShape = new THREE.Shape();
  doorShape.moveTo(-doorWidth / 2, 0); doorShape.lineTo(doorWidth / 2, 0); doorShape.lineTo(doorWidth / 2, DOOR.h - doorWidth / 2);
  doorShape.absarc(0, DOOR.h - doorWidth / 2, doorWidth / 2, 0, Math.PI, false); doorShape.lineTo(-doorWidth / 2, 0);
  const door = mesh(applyBoxUV(new THREE.ExtrudeGeometry(doorShape, { depth: 0.07, bevelEnabled: false, curveSegments: 14 }), 1), doorWood, { name: 'door' });
  door.position.set(0, 0, D + T / 2);
  door.userData.doorTo = 'courtyard';
  const seam = box(0.025, DOOR.h - 0.05, 0.09, wood, 0.6, 'beam');
  seam.position.set(0, (DOOR.h - 0.05) / 2, D + T / 2 - 0.02);
  group.add(door, seam);

  // Carved plaster panels: two beside the door, one over the bench.
  const panels = [
    { w: 1.1, h: 1.65, pos: [-1.9, 1.45, D - 0.02], rotY: Math.PI },
    { w: 1.1, h: 1.65, pos: [1.9, 1.45, D - 0.02], rotY: Math.PI },
    { w: 1.65, h: 1.1, pos: [W - 0.02, 1.85, 0.4], rotY: -Math.PI / 2 },
  ];
  for (const p of panels) {
    const panel = new THREE.Group();
    const face = mesh(applyBoxUV(new THREE.PlaneGeometry(p.w, p.h).translate(p.w / 2, p.h / 2, 0), 0.55).translate(-p.w / 2, -p.h / 2, 0), relief, { cast: false, name: 'relief' });
    face.position.z = 0.012;
    panel.add(face);
    frame(panel, wood, p.w, p.h, 0.05);
    panel.position.set(...p.pos);
    panel.rotation.y = p.rotY;
    group.add(panel);
  }

  // Above 1 on purpose: tone mapping turns it into over-exposed daylight.
  const outside = new THREE.Mesh(new THREE.PlaneGeometry(10, 4.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 2.7, 1.8), fog: false }));
  outside.position.set(0, 1.9, -D - T - 1.5);
  outside.name = 'outside';
  group.add(outside);

  return group;
}

// Fresh grass strewn over a straw mat, as laid out for a coffee ceremony.
function grassMatTexture(size = 512) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#b8955a';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = 'rgba(90,60,25,0.25)';
  for (let y = 0; y < size; y += 6) ctx.fillRect(0, y, size, 2);
  let s = 5;
  const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  ctx.lineCap = 'round';
  for (let i = 0; i < 900; i++) {
    const x = rand() * size, y = rand() * size, a = rand() * Math.PI * 2, len = 14 + rand() * 30;
    const g = 110 + rand() * 80;
    ctx.strokeStyle = `rgb(${g * 0.45 | 0},${g | 0},${g * 0.25 | 0})`;
    ctx.lineWidth = 1.5 + rand() * 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + Math.cos(a + 0.4) * len * 0.5, y + Math.sin(a + 0.4) * len * 0.5, x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function buildCoffeeCorner(loader, aniso) {
  const group = new THREE.Group();
  const mat = mesh(new THREE.PlaneGeometry(1.8, 1.4).rotateX(-Math.PI / 2), clothMaterial(grassMatTexture()), { cast: false, name: 'mat' });
  mat.position.set(COFFEE.x, 0.004, COFFEE.z);
  mat.userData.walkable = true;
  group.add(mat);

  // Rekebot: the low cabinet the cups are set out on.
  const wood = surfaceMaterial(loader, 'rough_wood', aniso, { color: 0x8a6448 });
  const parts = [
    new THREE.BoxGeometry(0.66, 0.04, 0.42).translate(0, 0.32, 0),
    new THREE.BoxGeometry(0.58, 0.16, 0.34).translate(0, 0.21, 0),
    ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => new THREE.BoxGeometry(0.05, 0.13, 0.05).translate(sx * 0.27, 0.065, sz * 0.15)),
  ];
  const rekebot = mesh(applyBoxUV(mergeGeometries(parts), 0.5), wood, { name: 'rekebot' });
  parts.forEach((g) => g.dispose());
  rekebot.position.set(COFFEE.x - 0.1, 0, COFFEE.z - 0.25);
  rekebot.rotation.y = 0.15;
  group.add(rekebot);

  const hanging = mesh(new THREE.PlaneGeometry(1.0, 1.4), clothMaterial(mudclothTexture(33, 256, { ground: '#4a2614', ink: '#ead6ae' })), { cast: false, name: 'hanging' });
  hanging.rotation.y = Math.PI / 2;
  hanging.position.set(-W + 0.015, 1.9, COFFEE.z);
  group.add(hanging);
  return group;
}

// Mesob: a woven basket table on a pedestal, with a conical lid.
function buildMesob() {
  const profile = [
    [0, 0], [0.2, 0], [0.2, 0.025], [0.14, 0.07], [0.1, 0.2], [0.11, 0.3], [0.2, 0.37], [0.26, 0.42],
    [0.27, 0.44], [0.25, 0.5], [0.17, 0.62], [0.08, 0.74], [0.04, 0.8], [0.02, 0.84], [0, 0.85],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const map = mesobTexture(3);
  map.repeat.set(3, 1);
  const basket = mesh(new THREE.LatheGeometry(profile, 32), new THREE.MeshStandardMaterial({ map, roughness: 0.9 }), { name: 'mesob' });
  const pivot = new THREE.Group();
  pivot.add(basket);
  return pivot;
}

function buildRug() {
  const tex = kenteTexture(21);
  tex.repeat.set(2, 1);
  const rug = mesh(new THREE.PlaneGeometry(2.6, 1.7).rotateX(-Math.PI / 2), clothMaterial(tex, { color: 0xd2c4b4 }), { cast: false, name: 'rug' });
  rug.position.set(CHANDELIER.x + 0.3, 0.004, CHANDELIER.z + 0.2);
  rug.userData.walkable = true;
  return rug;
}

// Models from Poly Haven (CC0); see CREDITS.md. Field meanings are listed in props.js.
const PROPS = [
  { key: 'chandelier', id: 'lantern_chandelier_01', x: CHANDELIER.x, y: 2.35, z: CHANDELIER.z, rotY: 0.3 },
  { key: 'bench', id: 'painted_wooden_bench', x: W - 0.3, z: 0.4, rotY: -Math.PI / 2 },
  { key: 'pillows', id: 'throw_pillows_01', on: 'bench', x: W - 0.24, z: 0.7, rotY: -Math.PI / 2, scale: 0.7 },
  { key: 'stool1', id: 'wooden_stool_02', x: COFFEE.x - 0.6, z: COFFEE.z + 0.45, rotY: 0.6 },
  { key: 'stool2', id: 'wooden_stool_02', x: COFFEE.x + 0.55, z: COFFEE.z + 0.35, rotY: -0.3 },
  { key: 'pachira', id: 'pachira_aquatica_01', x: W - 0.6, z: -D + 0.55, rotY: 0.8 },
  { key: 'calathea', id: 'calathea_orbifolia_01', x: -W + 0.5, z: -D + 0.5, rotY: 0.4 },
  { key: 'pot', id: 'planter_pot_clay', x: -W + 0.5, z: D - 0.5, rotY: 0.2, scale: 1.8 },
  // A ray down the pot's opening would land on its inside bottom, so the height is fixed.
  { key: 'potFern', id: 'fern_02', x: -W + 0.5, y: 0.3, z: D - 0.5, rotY: 0.5, scale: 0.55, shadow: false },

  { key: 'brassLantern', id: 'brass_diya_lantern', x: WINDOWS[0].x0 + 0.25, y: 0.92, z: -D - 0.12, rotY: 0.4, scale: 1.4, find: 'Brass lantern' },
  { key: 'brassPan', id: 'brass_pan_01', x: COFFEE.x - 0.75, z: COFFEE.z - 0.95, rotY: 0.8, find: 'Brass pan' },
  { key: 'antiqueVase', id: 'antique_ceramic_vase_01', x: W - 0.45, z: D - 0.5, rotY: 0.3, find: 'Antique vase' },
  { key: 'smallBrassVase', id: 'brass_vase_03', on: 'bench', from: 0.8, x: W - 0.4, z: 0.0, rotY: 0, find: 'Small brass vase' },
  // Decor between the windows; no repeats of this room's item models.
  { key: 'sideTable', id: 'painted_wooden_table', x: 0, z: -D + 0.38, rotY: 0, scale: 0.6 },
  { key: 'fruitBowl', id: 'wooden_bowl_01', on: 'sideTable', x: -0.35, z: -D + 0.38, rotY: 0 },
  { key: 'pomegranate1', id: 'food_pomegranate_01', on: 'fruitBowl', sink: 0.04, x: -0.42, z: -D + 0.35, rotY: 0.3 },
  { key: 'pomegranate2', id: 'food_pomegranate_01', on: 'fruitBowl', sink: 0.04, x: -0.29, z: -D + 0.32, rotY: 2.1 },
  { key: 'bananas', id: 'bananas', on: 'fruitBowl', sink: 0.04, x: -0.33, z: -D + 0.46, rotY: 1.4 },
  { key: 'lime1', id: 'food_lime_01', on: 'fruitBowl', sink: 0.04, x: -0.22, z: -D + 0.42, rotY: 0 },
  { key: 'lime2', id: 'food_lime_01', on: 'fruitBowl', sink: 0.04, x: -0.47, z: -D + 0.46, rotY: 1 },
  { key: 'tableVase', id: 'ceramic_vase_04', on: 'sideTable', x: 0.12, z: -D + 0.34, rotY: 0 },
  { key: 'tableFlowers', id: 'flower_gazania', on: 'tableVase', sink: 0.03, x: 0.12, z: -D + 0.34, rotY: 0.4, scale: 0.4, shadow: false },
  { key: 'brassDish', id: 'brass_pot_02', on: 'sideTable', x: 0.5, z: -D + 0.4, rotY: 0.5, scale: 0.8 },
  { key: 'flowerPot', id: 'planter_pot_clay', x: -1.0, z: -D + 0.38, rotY: 0.2, scale: 1.6 },
  { key: 'anthurium', id: 'anthurium_botany_01', on: 'flowerPot', sink: 0.04, x: -1.0, z: -D + 0.38, rotY: 0.9, scale: 0.45, shadow: false },
];

export default {
  id: 'hall',
  title: 'The Terracotta Hall',
  items: [...PROPS.filter((p) => p.find).map((p) => ({ key: p.key, label: p.find })), { key: 'mesob', label: 'Mesob basket' }],
  entrances: {
    start: { x: 0.3, z: 2.3, lookAt: [-2.2, 0.7, -1.2] },
    courtyard: { x: 0.3, z: 2.3, lookAt: [-2.2, 0.7, -1.2] }, // just inside the south door
  },

  async build({ loaders, isTouch, maxAnisotropy, loadProps }) {
    const group = new THREE.Group();
    group.name = 'room:hall';
    group.add(buildArchitecture(loaders.texture, maxAnisotropy), buildCoffeeCorner(loaders.texture, maxAnisotropy), buildRug());
    group.add(new THREE.HemisphereLight(0xf2e4d4, 0x3a3028, 1.4));

    // The only shadow caster; its box must enclose walls and ceiling or sun leaks through them.
    const sun = new THREE.DirectionalLight(0xffd29a, 4);
    sun.target.position.set(0, 1.8, 0);
    sun.position.copy(sun.target.position).addScaledVector(SUN_DIRECTION, -14);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(isTouch ? 1024 : 2048);
    Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 7, far: 22 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 3;
    group.add(sun, sun.target);

    const roomBox = new THREE.Box3(new THREE.Vector3(-W, 0, -D), new THREE.Vector3(W, H - 0.3, D));
    for (const w of WINDOWS) {
      const rectangle = { ...w, y1: w.y1 - (w.x1 - w.x0) * 0.15 }; // the shaft is square-topped; keep it inside the arch
      const shaft = createLightShaft(rectangle, -D - T / 2, SUN_DIRECTION);
      const dust = createDust(shaft, roomBox, isTouch ? 90 : 150);
      // Fake bounce light from the sunlit floor patch.
      const center = new THREE.Vector3((w.x0 + w.x1) / 2, (w.y0 + w.y1) / 2, -D);
      const hit = center.addScaledVector(SUN_DIRECTION, center.y / -SUN_DIRECTION.y);
      const bounce = new THREE.PointLight(0xffb070, 1.3, 5, 2);
      bounce.position.set(hit.x, 0.4, hit.z);
      group.add(shaft, dust, bounce);
    }

    const mesob = buildMesob();
    mesob.name = 'mesob';
    mesob.position.set(COFFEE.x + 1.1, 0, COFFEE.z - 0.5);
    const mesobDef = { key: 'mesob', find: 'Mesob basket' };
    mesob.userData = { def: mesobDef, findName: mesobDef.find, onFloor: true };
    group.add(mesob);
    mesob.traverse((child) => { if (child.isMesh) child.castShadow = child.receiveShadow = true; });

    const props = [...await loadProps(PROPS, group), mesob];

    const chandelier = props.find((p) => p.name === 'chandelier');
    const bounds = new THREE.Box3().setFromObject(chandelier);
    const center = bounds.getCenter(new THREE.Vector3());
    const light = new THREE.PointLight(0xffa050, 6, 10, 2);
    const glow = glowSprite();
    glow.scale.setScalar(0.6);
    light.position.copy(center);
    glow.position.copy(center);
    const chain = mesh(new THREE.CylinderGeometry(0.008, 0.008, H - bounds.max.y, 5), new THREE.MeshStandardMaterial({ color: 0x3a2a18, metalness: 0.6, roughness: 0.5 }), { name: 'chain' });
    chain.position.set(CHANDELIER.x, (bounds.max.y + H) / 2, CHANDELIER.z);
    group.add(light, glow, chain);
    const base = light.intensity;

    return {
      group,
      props,
      bounds: { minX: -W, maxX: W, minZ: -D, maxZ: D },
      obstacles: [{ x: COFFEE.x - 0.1, z: COFFEE.z - 0.25, r: 0.38 }], // the rekebot
      doors: [{ to: 'courtyard', x: 0, z: D - 0.28, r: 0.3 }],
      ambience: {
        background: new THREE.Color(0x0d0906),
        fog: new THREE.FogExp2(0x1a1714, 0.03),
        exposure: 1.45,
        environment: { capture: new THREE.Vector3(0, 1.6, 0) },
        environmentIntensity: 0.8,
      },
      update(dt, time) {
        flicker(light, base, time);
        glow.material.opacity = light.intensity / base;
      },
    };
  },
};
