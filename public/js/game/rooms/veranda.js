import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { applyBoxUV, surfaceMaterial, mesh, kenteTexture, mudclothTexture, clothMaterial } from '../materials.js';
import { flicker, glowSprite, createFireflies, createMist } from '../effects.js';
import { taperedTube, treeCardTexture, createForest, vineTexture, createVines, createGrass, seededRandom } from '../nature.js';

// The forest veranda: a raised deck at dusk, open to the forest on the south and east. Meters; north is -z.

const W = 3.5; // half width (x)
const D = 2.5; // half depth (z)
const T = 0.35; // wall thickness
const DROP = 0.9; // deck height above the forest floor
const ROOF_N = 3.15; // roof underside at the north wall
const ROOF_S = 2.7; // roof underside at the open south edge
const RAIL_H = 0.95;
const DOOR = { z0: -0.5, z1: 0.5, h: 2.1 }; // in the west wall
const TRUNK = new THREE.Vector3(2.3, 0, -1.3);
const HANG = { x: -0.5, z: -0.7 }; // the hanging lantern, over the rug
// From the south-east, so moonlight falls in through the open sides.
const MOON_FROM = new THREE.Vector3(0.5, 0.75, 0.45).normalize();
const SKY = 0x1d3438;

const roofY = (z) => THREE.MathUtils.lerp(ROOF_N, ROOF_S, (z + D) / (2 * D));
const box = (w, h, d, material, tile, name) => mesh(applyBoxUV(new THREE.BoxGeometry(w, h, d), tile), material, { name });

function polygon(points) {
  const s = new THREE.Shape();
  points.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  return s;
}

function buildArchitecture(loader, aniso) {
  const group = new THREE.Group();
  const planks = surfaceMaterial(loader, 'dark_wooden_planks', aniso);
  const stone = surfaceMaterial(loader, 'plaster_stone_wall_01', aniso, { color: 0xf2cdb0 });
  const thatch = surfaceMaterial(loader, 'thatch_roof_angled', aniso, { color: 0xb89a78 });
  const wood = surfaceMaterial(loader, 'rough_wood', aniso, { color: 0x8a6a50 });
  const doorWood = surfaceMaterial(loader, 'wood_shutter', aniso, { color: 0xc89a6a });
  const forestFloor = surfaceMaterial(loader, 'forest_leaves_02', aniso, { color: 0x9aa58a });

  const deck = box(2 * W, 0.12, 2 * D, planks, 2, 'deck');
  deck.position.y = -0.06;
  deck.userData.walkable = true;
  group.add(deck);

  const ground = mesh(applyBoxUV(new THREE.PlaneGeometry(90, 90).rotateX(-Math.PI / 2), 3), forestFloor, { cast: false, name: 'ground' });
  ground.position.y = -DROP;
  group.add(ground);

  // The walls run down to the forest floor and follow the roof slope at the top.
  const west = polygon([[-D - T, -DROP], [D, -DROP], [D, roofY(D) + 0.2], [-D - T, roofY(-D - T) + 0.2]]);
  const doorHole = new THREE.Path();
  doorHole.moveTo(DOOR.z0, 0); doorHole.lineTo(DOOR.z1, 0); doorHole.lineTo(DOOR.z1, DOOR.h); doorHole.lineTo(DOOR.z0, DOOR.h); doorHole.closePath();
  west.holes.push(doorHole);
  const westWall = mesh(applyBoxUV(new THREE.ExtrudeGeometry(west, { depth: T, bevelEnabled: false }), 2), stone, { name: 'wall' });
  westWall.rotation.y = -Math.PI / 2; // local x -> world z, extrusion -> world -x
  westWall.position.x = -W;
  group.add(westWall);

  const north = polygon([[-W - T, -DROP], [W, -DROP], [W, ROOF_N + 0.2], [-W - T, ROOF_N + 0.2]]);
  const northWall = mesh(applyBoxUV(new THREE.ExtrudeGeometry(north, { depth: T, bevelEnabled: false }), 2), stone, { name: 'wall' });
  northWall.position.z = -D - T;
  group.add(northWall);

  const roofZ0 = -D - T, roofZ1 = D + 0.6;
  const slope = Math.atan2(ROOF_N - ROOF_S, 2 * D);
  const roofLength = (roofZ1 - roofZ0) / Math.cos(slope);
  const roof = box(2 * W + T + 0.7, 0.16, roofLength, thatch, 1.5, 'roof');
  roof.rotation.x = slope;
  roof.position.set((-T + 0.6) / 2, roofY((roofZ0 + roofZ1) / 2) + 0.08, (roofZ0 + roofZ1) / 2);
  group.add(roof);
  for (let i = 0; i <= 8; i++) {
    const rafter = box(0.09, 0.14, 2 * D + 0.5, wood, 0.8, 'beam');
    rafter.rotation.x = slope;
    rafter.position.set(-W + 0.1 + i * ((2 * W - 0.2) / 8), roofY(0.25) - 0.07, 0.25);
    group.add(rafter);
  }
  const southBeam = box(2 * W + 0.2, 0.2, 0.16, wood, 0.8, 'beam');
  southBeam.position.set(0.1, ROOF_S - 0.1, D - 0.07);
  const eastBeam = box(0.16, 0.2, 2 * D, wood, 0.8, 'beam');
  eastBeam.rotation.x = slope;
  eastBeam.position.set(W - 0.07, roofY(0) - 0.1, 0);
  group.add(southBeam, eastBeam);

  const postSpots = [[-1.75, D - 0.07], [0, D - 0.07], [1.75, D - 0.07], [W - 0.07, D - 0.07], [W - 0.07, 0.85], [W - 0.07, -0.85]];
  for (const [x, z] of postSpots) {
    const h = roofY(z) - 0.2 + DROP;
    const post = box(0.14, h, 0.14, wood, 0.8, 'post');
    post.position.set(x, -DROP + h / 2, z);
    group.add(post);
  }

  for (const y of [RAIL_H, 0.5]) {
    const south = box(2 * W, 0.07, 0.09, wood, 0.8, 'rail');
    south.position.set(0, y, D - 0.07);
    const east = box(0.09, 0.07, 2 * D, wood, 0.8, 'rail');
    east.position.set(W - 0.07, y, 0);
    group.add(south, east);
  }
  const balusterSpots = [];
  for (let x = -W + 0.2; x < W - 0.1; x += 0.3) balusterSpots.push([x, D - 0.07]);
  for (let z = -D + 0.2; z < D - 0.1; z += 0.3) balusterSpots.push([W - 0.07, z]);
  const balusters = new THREE.InstancedMesh(applyBoxUV(new THREE.BoxGeometry(0.04, RAIL_H, 0.04).translate(0, RAIL_H / 2, 0), 0.5), wood, balusterSpots.length);
  balusterSpots.forEach(([x, z], i) => balusters.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, z)));
  balusters.castShadow = balusters.receiveShadow = true;
  balusters.name = 'rail';
  group.add(balusters);

  const door = box(0.06, DOOR.h, DOOR.z1 - DOOR.z0, doorWood, 1, 'door');
  door.position.set(-W - T / 2, DOOR.h / 2, (DOOR.z0 + DOOR.z1) / 2);
  door.userData.doorTo = 'courtyard';
  const lintel = box(0.14, 0.14, DOOR.z1 - DOOR.z0 + 0.3, wood, 0.6, 'beam');
  lintel.position.set(-W + 0.01, DOOR.h + 0.07, 0);
  group.add(door, lintel);

  return group;
}

function buildTrunk(bark) {
  const curve = (points) => new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const parts = [
    taperedTube(curve([[0, -DROP - 0.2, 0], [0.05, 0.6, 0.03], [-0.08, 1.7, 0.06], [0.04, 2.6, -0.05], [0.12, 3.8, 0]]), 0.36, 0.24, 18, 14, 1.2),
    taperedTube(curve([[0.04, 2.2, -0.03], [0.6, 2.75, 0.25], [1.3, 3.3, 0.45], [2.0, 3.9, 0.5]]), 0.17, 0.08, 10, 9, 1.2),
    taperedTube(curve([[-0.02, 2.45, 0.02], [-0.5, 2.95, -0.35], [-1.0, 3.6, -0.6]]), 0.15, 0.08, 8, 9, 1.2),
  ];
  const rand = seededRandom(31);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + rand() * 0.6;
    const out = 0.55 + rand() * 0.35;
    parts.push(taperedTube(curve([
      [Math.cos(a) * 0.1, 0.45, Math.sin(a) * 0.1],
      [Math.cos(a) * 0.3, 0.12, Math.sin(a) * 0.3],
      [Math.cos(a) * out, 0.02, Math.sin(a) * out],
    ]), 0.12, 0.03, 8, 7, 1.2));
  }
  const trunk = new THREE.Mesh(mergeGeometries(parts), bark);
  parts.forEach((g) => g.dispose());
  trunk.castShadow = trunk.receiveShadow = true;
  trunk.name = 'trunk';
  trunk.position.copy(TRUNK);
  return trunk;
}

function buildRug() {
  const tex = mudclothTexture(27, 256, { ground: '#3a2418', ink: '#e8d2a6' });
  tex.repeat.set(2, 1.4);
  const rug = mesh(new THREE.PlaneGeometry(2.4, 1.6).rotateX(-Math.PI / 2), clothMaterial(tex), { cast: false, name: 'rug' });
  rug.position.set(-1.2, 0.004, -0.75);
  rug.userData.walkable = true;
  return rug;
}

function vineAnchors(rand, count) {
  const anchors = [];
  for (let i = 0; i < count; i++) {
    const onSouth = i % 3 !== 0;
    const x = onSouth ? -W + 0.4 + rand() * (2 * W - 0.6) : W - 0.06;
    const z = onSouth ? D - 0.06 : -D + 0.5 + rand() * (2 * D - 0.8);
    anchors.push({ x, y: (onSouth ? ROOF_S : roofY(z)) - 0.12, z, length: 0.6 + rand() * 0.8, rotY: (onSouth ? 0 : Math.PI / 2) + (rand() - 0.5) * 0.8 });
  }
  return anchors;
}

function grassSpots(rand, count) {
  const spots = [];
  while (spots.length < count) {
    const x = -2 + rand() * 11, z = -2 + rand() * 11;
    if (x < W + 0.3 && z < D + 0.3) continue;
    spots.push(new THREE.Vector3(x, -DROP, z));
  }
  return spots;
}

// Models from Poly Haven (CC0) and Sketchfab (CC BY 4.0, see CREDITS.md). Field meanings are listed in props.js.
const PROPS = [
  { key: 'sofa', id: 'painted_wooden_sofa', x: -1.2, z: -2.08, rotY: 0 },
  { key: 'table', id: 'painted_wooden_table', x: -3.0, z: 1.45, rotY: Math.PI / 2, scale: 0.75 },
  { key: 'lantern', id: 'wooden_lantern_01', on: 'table', x: -3.0, z: 1.95, rotY: 0.4 },
  { key: 'hangingLantern', id: 'wooden_lantern_01', x: HANG.x, y: 1.9, z: HANG.z, rotY: 1.1 },
  { key: 'pachira', id: 'pachira_aquatica_01', x: 2.95, z: -2.1, rotY: 0.8 },
  { key: 'calathea', id: 'calathea_orbifolia_01', x: -3.0, z: -2.05, rotY: 0.4 },
  { key: 'pot', id: 'planter_pot_clay', x: 0.85, z: 2.1, rotY: 0.2, scale: 1.8 },
  // A ray down the pot's opening would land on its inside bottom, so the height is fixed.
  { key: 'potFern', id: 'fern_02', x: 0.85, y: 0.3, z: 2.1, rotY: 0.5, scale: 0.55, shadow: false },
  { key: 'fern1', id: 'fern_02', x: 4.5, y: -DROP, z: 0.4, rotY: 0.3, scale: 1.4, shadow: false },
  { key: 'fern2', id: 'fern_02', x: 1.3, y: -DROP, z: 3.5, rotY: 2.0, scale: 1.5, shadow: false },
  { key: 'fern3', id: 'fern_02', x: -1.6, y: -DROP, z: 3.4, rotY: 4.1, scale: 1.3, shadow: false },
  { key: 'fern4', id: 'fern_02', x: 4.4, y: -DROP, z: -1.9, rotY: 1.2, scale: 1.4, shadow: false },
  { key: 'fern5', id: 'fern_02', x: 3.9, y: -DROP, z: 3.4, rotY: 5.0, scale: 1.6, shadow: false },

  { key: 'djembe', id: 'djembe', x: 1.6, z: 2.0, rotY: 0.3, find: 'Djembe' },
  { key: 'handDrum', id: 'djembe_scan', x: 0.45, z: -2.1, rotY: 1.2, find: 'Hand drum' },
  { key: 'kora', id: 'kora', x: 3.05, z: 0.15, rotY: 0, find: 'Kora' },
  { key: 'bananas', id: 'bananas', on: 'table', x: -3.0, z: 1.0, rotY: 0.6, find: 'Bananas' },
  { key: 'avocado', id: 'food_avocado_01', on: 'sofa', from: 0.9, x: -0.25, z: -2.0, rotY: 0.2, find: 'Avocado' },
  { key: 'ginger', id: 'food_ginger_01', x: 2.85, z: -0.85, rotY: 0.7, tilt: [0, 0, Math.PI / 2], scale: 0.35, find: 'Ginger root' },
  { key: 'sungka', id: 'sungka_board_02', x: -1.5, y: 0.006, z: -1.15, rotY: 0.25, find: 'Sungka board' },
  { key: 'brassVase', id: 'brass_vase_01', x: -3.05, z: -1.35, rotY: 0.3, find: 'Tall brass vase' },
  { key: 'ceramicVase', id: 'ceramic_vase_01', x: 1.3, z: -2.25, rotY: 0, find: 'White vase' },
  { key: 'lime', id: 'food_lime_01', x: W - 0.07, y: RAIL_H + 0.035, z: 1.6, rotY: 0, find: 'Lime' },
  // Decor; no repeats of this room's item models.
  { key: 'sofaPillows', id: 'throw_pillows_01', on: 'sofa', x: -1.55, z: -2.05, rotY: 0, scale: 0.8 },
  { key: 'flowerPot', id: 'planter_pot_clay', x: -0.1, z: 2.1, rotY: 0.6, scale: 1.8 },
  { key: 'anthurium', id: 'anthurium_botany_01', on: 'flowerPot', sink: 0.05, x: -0.1, z: 2.1, rotY: 2.2, scale: 0.5, shadow: false },
  { key: 'fruitDish', id: 'brass_pot_02', x: 1.0, z: 0.95, rotY: 0.3 },
  { key: 'pomegranate1', id: 'food_pomegranate_01', on: 'fruitDish', sink: 0.05, x: 0.95, z: 0.95, rotY: 0.2 },
  { key: 'pomegranate2', id: 'food_pomegranate_01', on: 'fruitDish', sink: 0.05, x: 1.07, z: 1.01, rotY: 1.9 },
  { key: 'lychee1', id: 'food_lychee_01', on: 'fruitDish', sink: 0.05, x: 1.04, z: 0.87, rotY: 0 },
  { key: 'lychee2', id: 'food_lychee_01', on: 'fruitDish', sink: 0.05, x: 1.10, z: 0.92, rotY: 1 },
  { key: 'lychee3', id: 'food_lychee_01', on: 'fruitDish', sink: 0.05, x: 0.90, z: 1.04, rotY: 2 },
  { key: 'lychee4', id: 'food_lychee_01', on: 'fruitDish', sink: 0.05, x: 0.98, z: 1.06, rotY: 3 },
];

export default {
  id: 'veranda',
  title: 'The Forest Veranda',
  items: PROPS.filter((p) => p.find).map((p) => ({ key: p.key, label: p.find })),
  entrances: {
    start: { x: -2.85, z: 0, lookAt: [2.4, 1.1, 1.6] },
    courtyard: { x: -2.85, z: 0, lookAt: [2.4, 1.1, 1.6] },
  },

  async build({ loaders, isTouch, maxAnisotropy, loadProps }) {
    const group = new THREE.Group();
    group.name = 'room:veranda';
    const rand = seededRandom(9);

    group.add(buildArchitecture(loaders.texture, maxAnisotropy));
    const bark = surfaceMaterial(loaders.texture, 'bark_brown_02', maxAnisotropy, { color: 0xb8a690 });
    group.add(buildTrunk(bark), buildRug());

    // The only shadow caster.
    const moon = new THREE.DirectionalLight(0x9cc3e6, 1.5);
    moon.position.copy(MOON_FROM).multiplyScalar(14);
    moon.castShadow = true;
    moon.shadow.mapSize.setScalar(isTouch ? 1024 : 2048);
    Object.assign(moon.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 4, far: 26 });
    moon.shadow.bias = -0.0005;
    moon.shadow.normalBias = 0.04;
    moon.shadow.radius = 4;
    group.add(moon, moon.target);
    group.add(new THREE.HemisphereLight(0x6f9aa6, 0x2b2117, 0.85));

    const [leaf1, leaf3] = await Promise.all(['leaf001', 'leaf003'].map(async (n) => (await loaders.texture.loadAsync(`textures/${n}.webp`)).image));
    const scale = isTouch ? 0.6 : 1;
    const ring = (count, near, far, height) => ({ count: Math.round(count * scale), near, far, height });
    const forests = [
      createForest(treeCardTexture(leaf1, { seed: 2 }), { groundY: -DROP, seed: 4, rings: [ring(16, 6, 10, [6, 9]), ring(20, 12, 18, [8, 12])] }),
      createForest(treeCardTexture(leaf3, { seed: 5 }), { groundY: -DROP, seed: 7, rings: [ring(12, 7, 11, [5, 8]), ring(26, 18, 28, [10, 15])] }),
    ];
    const vines = createVines(vineTexture(leaf1, { seed: 4 }), vineAnchors(rand, isTouch ? 12 : 20));
    const grass = createGrass(grassSpots(rand, isTouch ? 90 : 160), { seed: 12 });
    const mist = createMist({ center: new THREE.Vector3(0, -DROP, 0), heights: [0.12, 0.4, 0.68], color: 0xa9c4c4, opacity: 0.5 });
    const fireflies = createFireflies(new THREE.Box3(new THREE.Vector3(-3, -0.8, -3), new THREE.Vector3(11, 2.6, 11)), isTouch ? 45 : 80);
    group.add(...forests, vines, grass, mist, fireflies);

    const props = await loadProps(PROPS, group);

    const seatRay = new THREE.Raycaster();
    const sofa = props.find((p) => p.name === 'sofa');
    sofa.updateWorldMatrix(true, true);
    const cushionShape = new RoundedBoxGeometry(0.46, 0.42, 0.13, 3, 0.05);
    [[kenteTexture(11), -1.85], [mudclothTexture(9, 256, { ground: '#5a2a16', ink: '#f0dfb8' }), -0.95]].forEach(([tex, x]) => {
      seatRay.set(new THREE.Vector3(x, 0.9, -2.0), new THREE.Vector3(0, -1, 0));
      const seat = seatRay.intersectObject(sofa, true)[0]?.point.y ?? 0.45;
      const cushion = mesh(cushionShape, clothMaterial(tex), { name: 'cushion' });
      cushion.position.set(x, seat + 0.2, -2.15);
      cushion.rotation.set(-0.3, (x + 1.4) * 0.2, 0);
      group.add(cushion);
    });

    const lanterns = ['lantern', 'hangingLantern'].map((key) => {
      const center = new THREE.Box3().setFromObject(props.find((p) => p.name === key)).getCenter(new THREE.Vector3());
      const light = new THREE.PointLight(0xffa055, 2.4, 7, 2);
      const glow = glowSprite();
      light.position.copy(center);
      glow.position.copy(center);
      group.add(light, glow);
      return { light, glow, base: light.intensity };
    });
    const hanging = props.find((p) => p.name === 'hangingLantern');
    const top = new THREE.Box3().setFromObject(hanging).max.y;
    const rope = mesh(new THREE.CylinderGeometry(0.006, 0.006, roofY(HANG.z) - top, 5), new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 1 }), { name: 'rope' });
    rope.position.set(HANG.x, (top + roofY(HANG.z)) / 2, HANG.z);
    group.add(rope);

    const obstacles = [{ x: TRUNK.x, z: TRUNK.z, r: 0.45 }];
    for (const [x, z] of [[-1.75, D - 0.07], [0, D - 0.07], [1.75, D - 0.07], [W - 0.07, 0.85], [W - 0.07, -0.85]]) obstacles.push({ x, z, r: 0.1 });

    return {
      group,
      props,
      bounds: { minX: -W, maxX: W - 0.1, minZ: -D, maxZ: D - 0.1 },
      obstacles,
      doors: [{ to: 'courtyard', x: -W + 0.28, z: 0, r: 0.3 }],
      ambience: {
        background: new THREE.Color(SKY),
        fog: new THREE.FogExp2(SKY, 0.055),
        exposure: 1.25,
        environment: { capture: new THREE.Vector3(0, 1.5, 0) },
        environmentIntensity: 0.6,
      },
      update(dt, time) {
        forests.forEach((f) => f.userData.update(time));
        vines.userData.update(time);
        grass.userData.update(time);
        mist.userData.update(time);
        fireflies.userData.update(time);
        for (const l of lanterns) {
          flicker(l.light, l.base, time);
          l.glow.material.opacity = l.light.intensity / l.base;
        }
      },
    };
  },
};
