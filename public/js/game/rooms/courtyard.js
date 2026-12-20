import * as THREE from 'three';
import { applyBoxUV, surfaceMaterial, mesh, kenteTexture, mudclothTexture, clothMaterial } from '../materials.js';
import { createDust } from '../effects.js';
import { createTree, leafClusterTexture, createGrass, createWater, seededRandom } from '../nature.js';

// The courtyard: open-air yard with a fig tree, a basin and an arcade. Meters; north is -z.

const W = 4.5; // half width (x)
const D = 4; // half depth (z)
const WALL_H = 2.8;
const T = 0.4; // wall thickness
const ARCADE_Z = 2.4; // front of the arcade
const BASIN = { x: 1.2, z: 0.6, r: 0.8, h: 0.5 };
const TREE = new THREE.Vector3(-2.2, 0, -1.6);
const HOUSE_DOOR = { z0: -0.5, z1: 0.5, h: 2.1 }; // in the west wall
const HALL_ARCH = { x0: 0.5, x1: 1.9, h: 2.45 }; // in the north wall
const GATE = { z0: 0.9, z1: 1.9, h: 2.0 }; // in the east wall

// Low west-south-west sun; skyRotation turns the sky glow to match.
const SUN_FROM = new THREE.Vector3(-0.7, 0.62, 0.35).normalize();

function wallMesh(shape, material, tile = 2) {
  const g = applyBoxUV(new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false, curveSegments: 10 }), tile);
  return mesh(g, material, { name: 'wall' });
}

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

function buildArchitecture(loader, aniso) {
  const group = new THREE.Group();
  // Linear tints above 1 lift the orange clay to a light grey-beige (target ≈ 0.22, 0.21, 0.17).
  const wallMat = surfaceMaterial(loader, 'patterned_clay_wall', aniso, { color: new THREE.Color(1.18, 2.33, 3.6) });
  const ground = surfaceMaterial(loader, 'dirt_floor', aniso, { color: 0xe8c9a4 });
  const tiles = surfaceMaterial(loader, 'terracotta_floor_tiles', aniso);
  const roofTiles = surfaceMaterial(loader, 'clay_roof_tiles_02', aniso);
  const wood = surfaceMaterial(loader, 'rough_wood', aniso);
  const doorWood = surfaceMaterial(loader, 'wood_shutter', aniso, { color: 0xc89a6a });
  const plaster = surfaceMaterial(loader, 'clay_plaster', aniso, { color: 0xd9b48c });

  const earth = mesh(applyBoxUV(new THREE.PlaneGeometry(2 * W, ARCADE_Z + D).rotateX(-Math.PI / 2), 2.5), ground, { cast: false, name: 'ground' });
  earth.position.set(0, 0, (ARCADE_Z - D) / 2);
  earth.userData.walkable = true;
  group.add(earth);
  const arcadeFloor = mesh(applyBoxUV(new THREE.PlaneGeometry(2 * W, D - ARCADE_Z).rotateX(-Math.PI / 2), 1.2), tiles, { cast: false, name: 'arcadeFloor' });
  arcadeFloor.position.set(0, 0.002, (ARCADE_Z + D) / 2);
  arcadeFloor.userData.walkable = true;
  group.add(arcadeFloor);

  const north = rect(-W - T, 0, W + T, WALL_H);
  north.holes.push(archPath(HALL_ARCH.x0, HALL_ARCH.x1, 0, HALL_ARCH.h));
  const northWall = wallMesh(north, wallMat);
  northWall.position.z = -D - T;
  group.add(northWall);

  const southWall = wallMesh(rect(-W - T, 0, W + T, WALL_H + 0.7), wallMat);
  southWall.position.z = D;
  group.add(southWall);

  const west = rect(-D - T, 0, D + T, WALL_H);
  const doorHole = new THREE.Path();
  doorHole.moveTo(HOUSE_DOOR.z0, 0); doorHole.lineTo(HOUSE_DOOR.z1, 0); doorHole.lineTo(HOUSE_DOOR.z1, HOUSE_DOOR.h); doorHole.lineTo(HOUSE_DOOR.z0, HOUSE_DOOR.h); doorHole.closePath();
  west.holes.push(doorHole);
  const westWall = wallMesh(west, wallMat);
  westWall.rotation.y = -Math.PI / 2; // local x -> world z, extrusion -> world -x
  westWall.position.x = -W;
  group.add(westWall);

  const east = rect(-D - T, 0, D + T, WALL_H);
  const gateHole = new THREE.Path();
  // rotation +90° maps local x to world -z, so flip the gate's z range
  gateHole.moveTo(-GATE.z1, 0); gateHole.lineTo(-GATE.z0, 0); gateHole.lineTo(-GATE.z0, GATE.h); gateHole.lineTo(-GATE.z1, GATE.h); gateHole.closePath();
  east.holes.push(gateHole);
  const eastWall = wallMesh(east, wallMat);
  eastWall.rotation.y = Math.PI / 2;
  eastWall.position.x = W;
  group.add(eastWall);

  // Wall caps catch the low sun and draw a crisp line against the sky.
  const capMat = plaster.clone();
  capMat.color.setRGB(1.3, 2.04, 3.7);
  for (const [w, d, x, z] of [
    [2 * W + 2 * T + 0.1, T + 0.1, 0, -D - T / 2],
    [T + 0.1, 2 * D + 2 * T, -W - T / 2, 0],
    [T + 0.1, 2 * D + 2 * T, W + T / 2, 0],
  ]) {
    const cap = mesh(applyBoxUV(new THREE.BoxGeometry(w, 0.1, d), 1), capMat, { name: 'wallCap' });
    cap.position.set(x, WALL_H + 0.05, z);
    group.add(cap);
  }

  const arcadeShape = rect(-W, 0, W, WALL_H + 0.1);
  const span = (2 * W) / 4;
  for (let i = 0; i < 4; i++) {
    const cx = -W + span * (i + 0.5);
    arcadeShape.holes.push(archPath(cx - 0.75, cx + 0.75, 0, 2.35));
  }
  const arcade = mesh(applyBoxUV(new THREE.ExtrudeGeometry(arcadeShape, { depth: 0.35, bevelEnabled: false, curveSegments: 14 }), 2), wallMat, { name: 'arcade' });
  arcade.position.z = ARCADE_Z - 0.35;
  group.add(arcade);

  const roofDepth = D - ARCADE_Z + 0.9;
  const slope = Math.atan2(0.5, roofDepth);
  const roof = mesh(applyBoxUV(new THREE.BoxGeometry(2 * W + 0.4, 0.08, roofDepth / Math.cos(slope)), 1.0), roofTiles, { name: 'roof' });
  roof.rotation.x = -slope;
  roof.position.set(0, WALL_H + 0.42, (ARCADE_Z - 0.6 + D) / 2);
  group.add(roof);
  for (let i = 0; i <= 8; i++) {
    const beam = mesh(applyBoxUV(new THREE.BoxGeometry(0.09, 0.12, D - ARCADE_Z + 0.5), 0.8), wood, { name: 'beam' });
    beam.position.set(-W + 0.05 + i * ((2 * W - 0.1) / 8), WALL_H + 0.36, (ARCADE_Z + D) / 2 - 0.05);
    beam.rotation.x = -slope;
    group.add(beam);
  }

  const doorParts = [];
  const houseDoor = mesh(applyBoxUV(new THREE.BoxGeometry(0.06, HOUSE_DOOR.h, HOUSE_DOOR.z1 - HOUSE_DOOR.z0), 1), doorWood, { name: 'door' });
  houseDoor.position.set(-W - T / 2, HOUSE_DOOR.h / 2, (HOUSE_DOOR.z0 + HOUSE_DOOR.z1) / 2);
  houseDoor.userData.doorTo = 'house';
  doorParts.push(houseDoor);

  const archW = HALL_ARCH.x1 - HALL_ARCH.x0;
  const archShape = new THREE.Shape();
  archShape.moveTo(-archW / 2, 0); archShape.lineTo(archW / 2, 0); archShape.lineTo(archW / 2, HALL_ARCH.h - archW / 2);
  archShape.absarc(0, HALL_ARCH.h - archW / 2, archW / 2, 0, Math.PI, false); archShape.lineTo(-archW / 2, 0);
  const hallDoor = mesh(applyBoxUV(new THREE.ExtrudeGeometry(archShape, { depth: 0.07, bevelEnabled: false, curveSegments: 14 }), 1), doorWood, { name: 'door' });
  hallDoor.position.set((HALL_ARCH.x0 + HALL_ARCH.x1) / 2, 0, -D - T / 2);
  hallDoor.userData.doorTo = 'hall';
  doorParts.push(hallDoor);
  // seam between the two door leaves
  const seam = mesh(new THREE.BoxGeometry(0.025, HALL_ARCH.h - 0.05, 0.09), wood, { name: 'beam' });
  seam.position.set((HALL_ARCH.x0 + HALL_ARCH.x1) / 2, (HALL_ARCH.h - 0.05) / 2, -D - T / 2 + 0.04);
  group.add(seam);

  const gate = mesh(applyBoxUV(new THREE.BoxGeometry(0.06, GATE.h, GATE.z1 - GATE.z0), 1), doorWood, { name: 'door' });
  gate.position.set(W + T / 2, GATE.h / 2, (GATE.z0 + GATE.z1) / 2);
  gate.userData.doorTo = 'veranda';
  doorParts.push(gate);
  group.add(...doorParts);

  for (const [w, h, d, x, y, z] of [
    [0.14, 0.14, HOUSE_DOOR.z1 - HOUSE_DOOR.z0 + 0.3, -W + 0.01, HOUSE_DOOR.h + 0.07, 0],
    [0.14, 0.14, GATE.z1 - GATE.z0 + 0.3, W - 0.01, GATE.h + 0.07, (GATE.z0 + GATE.z1) / 2],
  ]) {
    const lintel = mesh(applyBoxUV(new THREE.BoxGeometry(w, h, d), 0.6), wood, { name: 'beam' });
    lintel.position.set(x, y, z);
    group.add(lintel);
  }

  const profile = [
    new THREE.Vector2(BASIN.r - 0.12, 0), new THREE.Vector2(BASIN.r, 0), new THREE.Vector2(BASIN.r + 0.03, BASIN.h - 0.06),
    new THREE.Vector2(BASIN.r + 0.06, BASIN.h), new THREE.Vector2(BASIN.r - 0.14, BASIN.h), new THREE.Vector2(BASIN.r - 0.14, 0.1),
  ];
  const basinGeom = new THREE.LatheGeometry(profile, 40);
  const basin = mesh(applyBoxUV(basinGeom, 0.8), plaster, { name: 'basin' });
  basin.position.set(BASIN.x, 0, BASIN.z);
  group.add(basin);

  return { group, wood, plaster };
}

function buildTextiles(woodMaterial) {
  const group = new THREE.Group();
  group.name = 'textiles';
  const x = W - 0.75;
  const z0 = -3.3, z1 = -0.7;
  for (const z of [z0, z1]) {
    const post = mesh(applyBoxUV(new THREE.CylinderGeometry(0.04, 0.05, 2.1, 8).translate(0, 1.05, 0), 0.6), woodMaterial, { name: 'post' });
    post.position.set(x, 0, z);
    group.add(post);
  }
  const rope = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008, 0.008, z1 - z0, 5).rotateX(Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0xc9b38a, roughness: 1 }),
  );
  rope.position.set(x, 2.02, (z0 + z1) / 2);
  rope.castShadow = true;
  group.add(rope);

  const cloths = [
    { tex: kenteTexture(3), z: -2.85, w: 0.75, h: 1.25 },
    { tex: mudclothTexture(5), z: -2.0, w: 0.8, h: 1.1 },
    { tex: kenteTexture(8), z: -1.15, w: 0.7, h: 1.35 },
  ];
  const swaying = [];
  for (const c of cloths) {
    // Extra vertex columns so the cloth can sway.
    const g = new THREE.PlaneGeometry(c.w, c.h, 6, 8).translate(0, -c.h / 2, 0);
    g.rotateY(-Math.PI / 2); // face west, toward the courtyard
    const cloth = mesh(g, clothMaterial(c.tex), { name: 'cloth' });
    cloth.position.set(x, 2.0, c.z);
    cloth.userData.base = g.attributes.position.array.slice();
    swaying.push(cloth);
    group.add(cloth);
  }
  group.userData.update = (time) => {
    for (const [k, cloth] of swaying.entries()) {
      const pos = cloth.geometry.attributes.position;
      const base = cloth.userData.base;
      for (let i = 0; i < pos.count; i++) {
        const drop = -base[i * 3 + 1]; // 0 at the rope, larger lower down
        pos.array[i * 3] = base[i * 3] + Math.sin(time * 1.4 + k + base[i * 3 + 2] * 3) * 0.05 * drop;
      }
      pos.needsUpdate = true;
    }
  };
  return group;
}

function buildMat(loader, aniso) {
  const group = new THREE.Group();
  const matMaterial = surfaceMaterial(loader, 'tatami_mat', aniso, { color: 0xd9b98a });
  const mat = mesh(applyBoxUV(new THREE.PlaneGeometry(2.2, 1.6).rotateX(-Math.PI / 2), 0.9), matMaterial, { cast: false, name: 'mat' });
  mat.position.set(-1.6, 0.006, -0.3);
  mat.userData.walkable = true;
  group.add(mat);
  const blanketTex = mudclothTexture(13, 256, { ground: '#6b2e17', ink: '#f0dfb8' });
  blanketTex.repeat.set(1.5, 1);
  const blanket = mesh(new THREE.PlaneGeometry(1.1, 0.75).rotateX(-Math.PI / 2), clothMaterial(blanketTex), { cast: false, name: 'blanket' });
  blanket.position.set(-1.25, 0.012, -0.05);
  blanket.rotation.y = 0.2;
  blanket.userData.walkable = true;
  group.add(blanket);
  return group;
}

function buildWallHanging() {
  const tex = mudclothTexture(21, 256, { ground: '#2c1c14', ink: '#e9d8b4' });
  tex.repeat.set(2, 1.4);
  const hanging = mesh(new THREE.PlaneGeometry(1.8, 1.25), clothMaterial(tex, { side: THREE.FrontSide }), { cast: false, name: 'hanging' });
  hanging.position.set(1.2, 1.55, D - 0.01);
  hanging.rotation.y = Math.PI;
  return hanging;
}

function grassSpots(count) {
  const rand = seededRandom(17);
  const spots = [];
  const blocked = (x, z) =>
    Math.hypot(x - BASIN.x, z - BASIN.z) < BASIN.r + 0.15 ||
    (x > -2.75 && x < -0.45 && z > -1.15 && z < 0.55) || // the mat
    (Math.abs(z - (HOUSE_DOOR.z0 + HOUSE_DOOR.z1) / 2) < 1.1 && x < -W + 1.4) || // in front of the house door
    (z > ARCADE_Z - 0.4);
  while (spots.length < count) {
    const r = rand();
    let x, z;
    if (r < 0.45) {
      // along a wall
      const side = Math.floor(rand() * 3);
      if (side === 0) { x = -W + 0.15 + rand() * 0.35; z = -D + rand() * (ARCADE_Z + D - 0.4); }
      else if (side === 1) { x = W - 0.15 - rand() * 0.35; z = -D + rand() * (ARCADE_Z + D - 0.4); }
      else { x = -W + rand() * 2 * W; z = -D + 0.15 + rand() * 0.35; }
    } else if (r < 0.8) {
      // around the tree roots
      const a = rand() * Math.PI * 2, d = 0.5 + rand() * 1.6;
      x = TREE.x + Math.cos(a) * d; z = TREE.z + Math.sin(a) * d;
    } else {
      // around the basin
      const a = rand() * Math.PI * 2, d = BASIN.r + 0.2 + rand() * 0.6;
      x = BASIN.x + Math.cos(a) * d; z = BASIN.z + Math.sin(a) * d;
    }
    if (!blocked(x, z)) spots.push(new THREE.Vector3(x, 0, z));
  }
  return spots;
}

// Models from Poly Haven (CC0) and Sketchfab (CC0 and CC BY 4.0, see CREDITS.md). Field meanings are listed in props.js.
const PROPS = [
  { key: 'quiver', id: 'quiver_tree_02', x: 3.4, z: -3.2, rotY: 0.6, scale: 2.4 },
  { key: 'pachira1', id: 'pachira_aquatica_01', x: -3.85, z: -3.3, rotY: 0.4 },
  { key: 'pachira2', id: 'pachira_aquatica_01', x: -3.9, z: 1.75, rotY: 2.1 },
  { key: 'calathea', id: 'calathea_orbifolia_01', x: 2.35, z: 1.35, rotY: 0.2 },
  { key: 'anthurium', id: 'anthurium_botany_01', x: 0.15, z: 1.5, rotY: 1.0 },
  { key: 'fern', id: 'fern_02', x: -0.3, z: -3.55, rotY: 0.0, obstacle: false },
  { key: 'shrub1', id: 'shrub_03', x: 4.0, z: 2.0, rotY: 0.5 },
  { key: 'shrub2', id: 'shrub_03', x: -2.9, z: -3.55, rotY: 2.5 },
  { key: 'gazania1', id: 'flower_gazania', x: -0.9, z: -2.2, rotY: 0.3, obstacle: false, shadow: false },
  { key: 'gazania2', id: 'flower_gazania', x: 2.4, z: -0.6, rotY: 1.9, obstacle: false, shadow: false },
  { key: 'gazania3', id: 'flower_gazania', x: -3.4, z: -1.2, rotY: 4.0, obstacle: false, shadow: false },
  { key: 'pot1', id: 'planter_pot_clay', x: 3.95, z: -0.1, rotY: 0.2, scale: 1.6 },
  { key: 'bigVase', id: 'ceramic_vase_02', x: -2.25, z: 3.6, rotY: 0.4, scale: 2.2 },
  { key: 'bench', id: 'painted_wooden_bench', x: -0.6, z: 3.62, rotY: Math.PI },
  { key: 'pillows', id: 'throw_pillows_01', on: 'bench', x: -0.6, z: 3.65, rotY: Math.PI, scale: 0.85 },
  { key: 'pillowsMat', id: 'throw_pillows_01', x: -2.25, z: -0.75, rotY: 0.3, scale: 0.9, obstacle: false },
  { key: 'basket', id: 'wicker_basket_02', x: 3.3, z: 3.5, rotY: 0.7 },
  { key: 'stool', id: 'wooden_stool_02', x: 2.6, z: 3.3, rotY: 0.4 },

  { key: 'jug', id: 'metal_jug', x: BASIN.x + 0.58, y: BASIN.h, z: BASIN.z - 0.55, rotY: 0.8, find: 'Metal jug' },
  { key: 'pomegranate', id: 'food_pomegranate_01', x: TREE.x + 0.75, z: TREE.z + 0.45, rotY: 0.3, find: 'Pomegranate' },
  { key: 'clayVase', id: 'ceramic_vase_03', x: 2.25, z: 2.75, rotY: 0, find: 'Clay vase' },
  { key: 'brassVase', id: 'brass_vase_04', on: 'bench', x: -1.25, z: 3.6, rotY: 0.4, find: 'Brass vase' },
  { key: 'bowl', id: 'wooden_bowl_02', x: -1.05, y: 0.012, z: -0.1, rotY: 0.5, find: 'Wooden bowl' },
  { key: 'enamelPot', id: 'pot_enamel_01', x: -3.95, z: -2.2, rotY: 1.1, find: 'Enamel pot' },
  { key: 'shell', id: 'lambis_shell', x: -0.65, z: -3.45, rotY: 2.2, find: 'Seashell' },
  { key: 'zeer', id: 'zeer', x: 4.0, z: 2.75, rotY: -0.9, find: 'Clay water jar' },
  { key: 'cookingPot', id: 'marmite', x: 3.35, z: -2.0, rotY: 0.3, find: 'Cooking pot' },
  { key: 'calabash', id: 'calabash_bowl', x: -4.05, z: 3.55, rotY: 0, find: 'Calabash bowl' },
  { key: 'siftingBasket', id: 'sifting_basket', x: 3.9, z: 3.6, rotY: 1.3, find: 'Sifting basket' },
  // Decor; no repeats of this room's item models.
  { key: 'fruitBasket', id: 'wicker_basket_02', x: 0.75, z: -0.75, rotY: 0 },
  { key: 'bananas', id: 'bananas', on: 'fruitBasket', sink: 0.1, x: 0.78, z: -0.79, rotY: 0.4 },
  { key: 'avocado', id: 'food_avocado_01', on: 'fruitBasket', sink: 0.08, x: 0.9, z: -0.71, rotY: 0.8 },
  { key: 'lime1', id: 'food_lime_01', on: 'fruitBasket', sink: 0.06, x: 0.7, z: -0.69, rotY: 0 },
  { key: 'lime2', id: 'food_lime_01', on: 'fruitBasket', sink: 0.06, x: 0.87, z: -0.84, rotY: 1.5 },
  { key: 'vaseFlowers', id: 'flower_gazania', on: 'bigVase', sink: 0.05, x: -2.25, z: 3.6, rotY: 1.2, scale: 0.45, shadow: false },
];

export default {
  id: 'courtyard',
  title: 'The Courtyard',
  items: PROPS.filter((p) => p.find).map((p) => ({ key: p.key, label: p.find })),
  entrances: {
    start: { x: -3.65, z: 0.15, lookAt: [1.5, 1.9, -1.4] },
    house: { x: -3.65, z: 0.15, lookAt: [1.5, 1.9, -1.4] }, // through the west door, looking into the yard
    veranda: { x: 3.65, z: 1.4, lookAt: [-2.2, 1.8, -1.6] },
    hall: { x: (HALL_ARCH.x0 + HALL_ARCH.x1) / 2, z: -D + 0.6, lookAt: [-0.5, 1.5, 2] },
  },

  async build({ loaders, isTouch, maxAnisotropy, loadProps }) {
    const group = new THREE.Group();
    group.name = 'room:courtyard';
    const sky = await loaders.hdr('hdri/dikhololo_sunset_1k.hdr');

    const { group: architecture, wood } = buildArchitecture(loaders.texture, maxAnisotropy);
    group.add(architecture);

    // The only shadow caster; its box covers the yard, walls and tree crown.
    const sun = new THREE.DirectionalLight(0xffc48a, 3.4);
    sun.target.position.set(0, 1, 0);
    sun.position.copy(sun.target.position).addScaledVector(SUN_FROM, 14);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(isTouch ? 1024 : 2048);
    Object.assign(sun.shadow.camera, { left: -7.5, right: 7.5, top: 7, bottom: -7, near: 4, far: 26 });
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.04;
    sun.shadow.radius = 4;
    group.add(sun, sun.target);
    // Keeps the shade readable and blue.
    group.add(new THREE.HemisphereLight(0xaab8cc, 0x6e6052, 0.55));
    // Fake bounce from the sunlit ground into the arcade shade.
    const bounce = new THREE.PointLight(0xffb070, 2.2, 7, 2);
    bounce.position.set(0.5, 0.6, 1.4);
    group.add(bounce);

    const bark = surfaceMaterial(loaders.texture, 'bark_brown_02', maxAnisotropy, { color: 0xc9b59b });
    const leafImage = (await loaders.texture.loadAsync('textures/leaf001.webp')).image;
    const leafTexture = leafClusterTexture(leafImage, { seed: 4 });
    const tree = createTree({ barkMaterial: bark, leafTexture, position: TREE, height: 4.2, leafCount: isTouch ? 300 : 480 });
    group.add(tree);
    const grass = createGrass(grassSpots(isTouch ? 140 : 260));
    group.add(grass);
    const water = createWater(BASIN.r - 0.13);
    water.position.set(BASIN.x, BASIN.h - 0.09, BASIN.z);
    group.add(water);

    group.add(buildTextiles(wood), buildMat(loaders.texture, maxAnisotropy), buildWallHanging());

    const pollen = createDust(null, new THREE.Box3(new THREE.Vector3(-W, 0, -D), new THREE.Vector3(W, 3, ARCADE_Z)), isTouch ? 90 : 170,
      { color: '255,226,170', size: 0.016, opacity: 0.7, yRange: [0.4, 3.2] });
    group.add(pollen);

    const props = await loadProps(PROPS, group);

    // The outer bounds already stop you at the walls; these are the arcade piers.
    const obstacles = [];
    const span = (2 * W) / 4;
    for (let i = 0; i <= 4; i++) {
      const x = -W + span * i;
      obstacles.push({ minX: x - (i === 0 || i === 4 ? 0.4 : 0.38), maxX: x + (i === 0 || i === 4 ? 0.4 : 0.38), minZ: ARCADE_Z - 0.35, maxZ: ARCADE_Z });
    }
    obstacles.push({ x: BASIN.x, z: BASIN.z, r: BASIN.r + 0.05 });
    obstacles.push({ x: TREE.x + 0.15, z: TREE.z, r: 0.45 });
    obstacles.push({ x: W - 0.75, z: -3.3, r: 0.12 }, { x: W - 0.75, z: -0.7, r: 0.12 }); // line posts

    return {
      group,
      props,
      bounds: { minX: -W, maxX: W, minZ: -D, maxZ: D },
      obstacles,
      doors: [
        { to: 'house', x: -W + 0.28, z: (HOUSE_DOOR.z0 + HOUSE_DOOR.z1) / 2, r: 0.3 },
        { to: 'veranda', x: W - 0.28, z: (GATE.z0 + GATE.z1) / 2, r: 0.3 },
        { to: 'hall', x: (HALL_ARCH.x0 + HALL_ARCH.x1) / 2, z: -D + 0.28, r: 0.3 },
      ],
      ambience: {
        background: sky,
        backgroundIntensity: 0.9,
        environment: sky,
        environmentIntensity: 0.55,
        // Puts the sunset glow in the sun direction; the sun sits at u ≈ 0.6 in the HDR.
        skyRotation: 2.05,
        fog: new THREE.FogExp2(0xcfbca4, 0.012),
        exposure: 1.0,
      },
      update(dt, time) {
        tree.userData.update(time);
        grass.userData.update(time);
        water.userData.update(time);
        pollen.userData.update(time);
        group.getObjectByName('textiles').userData.update(time);
      },
    };
  },
};
