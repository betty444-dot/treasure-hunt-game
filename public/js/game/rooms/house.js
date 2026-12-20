import * as THREE from 'three';
import { applyBoxUV, surfaceMaterial, stoneWallMaterial, mesh, kenteTexture, clothMaterial } from '../materials.js';
import { createLightShaft, createDust, flicker, glowSprite } from '../effects.js';

// The starting room: a thatched house. Units are meters.

const ROOM = {
  halfWidth: 3, // x from -3 to 3
  halfDepth: 2.5, // z from -2.5 to 2.5
  eaveHeight: 2.6,
  ridgeHeight: 3.8,
  wallThickness: 0.3,
};

const WINDOW = { x0: -1.55, x1: -0.45, y0: 0.95, y1: 2.05 }; // in the back wall (z = -2.5)
const DOOR = { z0: 0.35, z1: 1.3, height: 2.05 }; // on the right wall (x = 3)

function wallGeometry(shape, tile) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: ROOM.wallThickness, bevelEnabled: false });
  return applyBoxUV(g, tile);
}

function buildShell(loader, maxAnisotropy) {
  const { halfWidth: W, halfDepth: D, eaveHeight: H, ridgeHeight: R, wallThickness: T } = ROOM;
  const group = new THREE.Group();
  group.name = 'room';

  const stone = stoneWallMaterial(loader, maxAnisotropy);
  const floorMat = surfaceMaterial(loader, 'clay_floor_001', maxAnisotropy);
  const thatch = surfaceMaterial(loader, 'thatch_roof_angled', maxAnisotropy);
  const wood = surfaceMaterial(loader, 'rough_wood', maxAnisotropy);
  const doorWood = surfaceMaterial(loader, 'wood_shutter', maxAnisotropy);
  const mat = surfaceMaterial(loader, 'tatami_mat', maxAnisotropy, { color: 0xd9b98a });

  const floor = mesh(applyBoxUV(new THREE.PlaneGeometry(2 * W, 2 * D).rotateX(-Math.PI / 2), 2), floorMat, { cast: false, name: 'floor' });
  floor.userData.walkable = true;
  group.add(floor);

  const rug = mesh(applyBoxUV(new THREE.PlaneGeometry(2.2, 1.5).rotateX(-Math.PI / 2), 0.9), mat, { cast: false, name: 'mat' });
  rug.position.set(0.2, 0.004, 0.55);
  rug.userData.walkable = true;
  group.add(rug);

  const back = new THREE.Shape();
  back.moveTo(-W - T, 0); back.lineTo(W + T, 0); back.lineTo(W + T, H); back.lineTo(-W - T, H); back.closePath();
  const hole = new THREE.Path();
  hole.moveTo(WINDOW.x0, WINDOW.y0); hole.lineTo(WINDOW.x1, WINDOW.y0); hole.lineTo(WINDOW.x1, WINDOW.y1); hole.lineTo(WINDOW.x0, WINDOW.y1); hole.closePath();
  back.holes.push(hole);
  const backWall = mesh(wallGeometry(back, 2), stone, { name: 'wall' });
  backWall.position.z = -D - T;
  group.add(backWall);

  const front = new THREE.Shape();
  front.moveTo(-W - T, 0); front.lineTo(W + T, 0); front.lineTo(W + T, H); front.lineTo(-W - T, H); front.closePath();
  const frontWall = mesh(wallGeometry(front, 2), stone, { name: 'wall' });
  frontWall.position.z = D;
  group.add(frontWall);

  // Gables overlap the front and back walls so no sunlight leaks through the corner seams.
  const gable = () => {
    const s = new THREE.Shape();
    s.moveTo(-D - T, 0); s.lineTo(D + T, 0); s.lineTo(D + T, H - 0.01); s.lineTo(D, H); s.lineTo(0, R + 0.15); s.lineTo(-D, H); s.lineTo(-D - T, H - 0.01); s.closePath();
    return s;
  };
  const left = mesh(wallGeometry(gable(), 2), stone, { name: 'wall' });
  left.rotation.y = -Math.PI / 2; // local x -> world z, extrusion -> world -x
  left.position.x = -W;
  group.add(left);
  const right = mesh(wallGeometry(gable(), 2), stone, { name: 'wall' });
  right.rotation.y = Math.PI / 2; // extrusion -> world +x
  right.position.x = W;
  group.add(right);

  const overhang = 0.45;
  const slope = Math.atan2(R - H, D);
  const run = D + overhang;
  const length = run / Math.cos(slope);
  const thickness = 0.14;
  for (const side of [1, -1]) {
    const geom = applyBoxUV(new THREE.BoxGeometry(2 * W + 2 * T + 0.6, thickness, length), 1.6);
    const slab = mesh(geom, thatch, { name: 'roof' });
    slab.rotation.x = side * slope;
    // Underside passes through (z = ±D, y = H) and (z = 0, y = R).
    const zMid = side * run / 2;
    const yUnder = R - (R - H) * (run / 2) / D;
    slab.position.set(0, yUnder + Math.cos(slope) * thickness / 2, zMid + side * Math.sin(slope) * thickness / 2);
    group.add(slab);

    for (const x of [-2.6, -1.3, 0, 1.3, 2.6]) {
      const rafter = mesh(applyBoxUV(new THREE.BoxGeometry(0.1, 0.13, length - 0.2), 0.8), wood, { name: 'beam' });
      rafter.rotation.x = side * slope;
      rafter.position.set(x, yUnder - Math.cos(slope) * 0.065, zMid - side * Math.sin(slope) * 0.065);
      group.add(rafter);
    }
  }

  const ridge = mesh(applyBoxUV(new THREE.BoxGeometry(2 * W, 0.22, 0.22), 0.8), wood, { name: 'beam' });
  ridge.position.set(0, R - 0.16, 0);
  group.add(ridge);
  for (const x of [-1.9, 0.1, 2.1]) {
    const tie = mesh(applyBoxUV(new THREE.BoxGeometry(0.17, 0.2, 2 * D + 2 * T), 0.8), wood, { name: 'beam' });
    tie.position.set(x, H - 0.1, 0);
    group.add(tie);
  }
  // The center post is a strong parallax cue because you walk around it.
  const post = mesh(applyBoxUV(new THREE.CylinderGeometry(0.09, 0.11, R - 0.27, 10), 0.8), wood, { name: 'beam' });
  post.position.set(-0.9, (R - 0.27) / 2, 0.15);
  group.add(post);

  const frameDepth = 0.08;
  const fw = WINDOW.x1 - WINDOW.x0, fh = WINDOW.y1 - WINDOW.y0;
  const cx = (WINDOW.x0 + WINDOW.x1) / 2, cy = (WINDOW.y0 + WINDOW.y1) / 2;
  const frameParts = [
    [fw + 0.2, 0.1, cx, WINDOW.y1 + 0.05],
    [fw + 0.2, 0.08, cx, WINDOW.y0 - 0.04],
    [0.1, fh, WINDOW.x0 - 0.05, cy],
    [0.1, fh, WINDOW.x1 + 0.05, cy],
  ];
  for (const [w, h, x, y] of frameParts) {
    const part = mesh(applyBoxUV(new THREE.BoxGeometry(w, h, frameDepth), 0.6), wood, { name: 'beam' });
    part.position.set(x, y, -D + frameDepth / 2 - 0.01);
    group.add(part);
  }
  for (const [w, h] of [[0.05, fh], [fw, 0.05]]) {
    const bar = mesh(applyBoxUV(new THREE.BoxGeometry(w, h, 0.05), 0.6), wood, { name: 'beam' });
    bar.position.set(cx, cy, -D - T / 2);
    group.add(bar);
  }

  const doorWidth = DOOR.z1 - DOOR.z0;
  const doorZ = (DOOR.z0 + DOOR.z1) / 2;
  const door = mesh(applyBoxUV(new THREE.BoxGeometry(0.06, DOOR.height, doorWidth), 1.0), doorWood, { name: 'door' });
  door.position.set(W - 0.02, DOOR.height / 2, doorZ);
  door.userData.doorTo = 'courtyard';
  group.add(door);
  for (const [h, w, y, z] of [
    [0.12, doorWidth + 0.24, DOOR.height + 0.06, doorZ],
    [DOOR.height, 0.12, DOOR.height / 2, DOOR.z0 - 0.06],
    [DOOR.height, 0.12, DOOR.height / 2, DOOR.z1 + 0.06],
  ]) {
    const part = mesh(applyBoxUV(new THREE.BoxGeometry(0.1, h, w), 0.6), wood, { name: 'beam' });
    part.position.set(W - 0.04, y, z);
    group.add(part);
  }

  // Above 1 on purpose: tone mapping turns it into over-exposed daylight.
  const outside = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 4),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.7, 2.0), fog: false })
  );
  outside.position.set(cx, 1.6, -D - T - 1.5);
  outside.name = 'outside';
  group.add(outside);

  const hanging = mesh(new THREE.PlaneGeometry(0.8, 1.1), clothMaterial(kenteTexture(21)), { cast: false, name: 'hanging' });
  hanging.rotation.y = Math.PI / 2;
  hanging.position.set(-W + 0.015, 1.5, -0.55);
  group.add(hanging);

  return group;
}

// Every model in the house. All are CC0 from Poly Haven (see CREDITS.md).
const PROPS = [
  { key: 'table', id: 'wooden_table_02', x: 0.55, z: -0.75, rotY: 0.08 },
  { key: 'stool1', id: 'wooden_stool_02', x: -0.35, z: 0.25, rotY: 0.5 },
  { key: 'stool2', id: 'wooden_stool_02', x: 1.25, z: 0.45, rotY: -0.4 },
  { key: 'shelf', id: 'wooden_bookshelf_worn', x: 1.85, z: -2.2, rotY: 0 },
  { key: 'bench', id: 'painted_wooden_bench', x: -2.72, z: 0.6, rotY: Math.PI / 2 },
  { key: 'pillows', id: 'throw_pillows_01', on: 'bench', x: -2.78, z: 0.6, rotY: Math.PI / 2, scale: 0.85 },
  { key: 'wheel', id: 'spinning_wheel_01', x: -2.35, z: -1.85, rotY: 0.7 },
  { key: 'chest', id: 'treasure_chest', x: 2.7, z: 1.75, rotY: -Math.PI / 2 },
  { key: 'basket', id: 'wicker_basket_02', x: -2.55, z: 1.95, rotY: 0.8 },
  { key: 'planter', id: 'planter_pot_clay', x: -1.95, z: -2.2, rotY: 0 },
  { key: 'aloe', id: 'potted_plant_04', x: -1.3, y: 0.95, z: -2.65, rotY: 0.3 }, // on the window sill
  { key: 'lantern', id: 'wooden_lantern_01', on: 'table', x: 0.95, z: -0.9, rotY: 0.4 },

  { key: 'elephant', id: 'carved_wooden_elephant', on: 'shelf', from: 1.3, x: 2.15, z: -2.2, rotY: -0.5, find: 'Elephant carving' },
  { key: 'lion', id: 'lion_head', on: 'shelf', x: 1.55, z: -2.25, rotY: 0.25, find: 'Lion carving' },
  { key: 'mancala', id: 'sungka_board', x: 0.35, z: 0.75, rotY: 1.2, find: 'Mancala board' },
  { key: 'bowl', id: 'wooden_bowl_01', on: 'table', x: 0.2, z: -0.6, rotY: 0, find: 'Wooden bowl' },
  { key: 'clayPot', id: 'ceramic_pot', x: -2.6, z: -0.55, rotY: 1.2, scale: 0.8, find: 'Clay pot' },
  { key: 'brassPot', id: 'brass_pot_01', x: 2.6, z: -0.6, rotY: 0, find: 'Brass pot' },
  { key: 'oilLamp', id: 'vintage_oil_lamp', x: -2.68, z: 1.45, rotY: 0, scale: 0.75, find: 'Oil lamp' },
  { key: 'candle', id: 'wooden_candlestick', on: 'chest', x: 2.7, z: 1.45, rotY: 0, find: 'Candlestick' },
  { key: 'spoon', id: 'wooden_spoon', on: 'table', x: 0.75, z: -0.45, rotY: 1.1, find: 'Wooden spoon' },
  { key: 'watch', id: 'vintage_pocket_watch', on: 'stool2', x: 1.25, z: 0.45, rotY: 0.6, tilt: [-Math.PI / 2, 0, 0], find: 'Pocket watch' },
  { key: 'smallBasket', id: 'wicker_basket_01', x: 0.35, z: -0.95, rotY: 0.3, find: 'Small basket' },
  { key: 'plate', id: 'carved_wooden_plate', on: 'shelf', from: 0.75, x: 1.6, z: -2.2, rotY: 0, tilt: [1.25, 0, 0], scale: 0.85, find: 'Carved plate' },
  // Decor, kept clear of the items. No decor repeats this room's item models, so nothing looks collectable that isn't.
  { key: 'pachira', id: 'pachira_aquatica_01', x: 0.3, z: -2.1, rotY: 0 },
  { key: 'sillPot', id: 'planter_pot_clay', x: -0.72, y: 0.95, z: -2.64, rotY: 0 },
  { key: 'sillFlowers', id: 'anthurium_botany_01', on: 'sillPot', sink: 0.03, x: -0.72, z: -2.64, rotY: 0.5, scale: 0.3, shadow: false },
  { key: 'fruitDish', id: 'brass_pot_02', on: 'table', x: 0.45, z: -0.95, rotY: 0.2 },
  { key: 'pomegranate', id: 'food_pomegranate_01', on: 'fruitDish', sink: 0.05, x: 0.4, z: -0.97, rotY: 0.4 },
  { key: 'avocado', id: 'food_avocado_01', on: 'fruitDish', sink: 0.05, x: 0.53, z: -0.9, rotY: 1.1, tilt: [0, 0, 1.3] },
  { key: 'lime1', id: 'food_lime_01', on: 'fruitDish', sink: 0.05, x: 0.34, z: -0.87, rotY: 0 },
  { key: 'lime2', id: 'food_lime_01', on: 'fruitDish', sink: 0.05, x: 0.55, z: -1.03, rotY: 2 },
  { key: 'shelfVase', id: 'ceramic_vase_04', on: 'shelf', from: 2.3, x: 2.25, z: -2.2, rotY: 0 },
  { key: 'shelfFlowers', id: 'flower_gazania', on: 'shelfVase', sink: 0.03, x: 2.25, z: -2.2, rotY: 0.7, scale: 0.4, shadow: false },
  { key: 'shelfBrass', id: 'brass_pot_02', on: 'shelf', from: 1.0, x: 2.0, z: -2.2, rotY: 0, scale: 0.8 },
  { key: 'shelfBowl', id: 'wooden_bowl_02', on: 'shelf', from: 1.6, x: 1.55, z: -2.2, rotY: 0 },
  { key: 'shelfFruit', id: 'food_pomegranate_01', on: 'shelfBowl', x: 1.55, z: -2.2, rotY: 1.7 },
];

export default {
  id: 'house',
  title: 'The House',
  items: PROPS.filter((p) => p.find).map((p) => ({ key: p.key, label: p.find })),
  // Keyed by the room you arrive from.
  entrances: {
    start: { x: 0.6, z: 1.8, lookAt: [-0.4, 1.0, -2.5] },
    courtyard: { x: 2.3, z: 0.82, yaw: Math.PI / 2 }, // just inside the door, facing into the room
  },

  async build({ loaders, isTouch, maxAnisotropy, loadProps }) {
    const group = new THREE.Group();
    group.name = 'room:house';
    const shell = buildShell(loaders.texture, maxAnisotropy);
    group.add(shell);

    // Near-neutral fill; a warm fill turned the grey stone brown.
    group.add(new THREE.HemisphereLight(0xece6de, 0x26221f, 0.85));

    // The only shadow-casting light.
    const windowCenter = new THREE.Vector3((WINDOW.x0 + WINDOW.x1) / 2, (WINDOW.y0 + WINDOW.y1) / 2, -ROOM.halfDepth);
    const sunDirection = new THREE.Vector3(0.28, -0.6, 1).normalize();
    const sun = new THREE.DirectionalLight(0xffd9a8, 3.6);
    // Must enclose walls and roof; outside its box the sun shines through the walls.
    sun.target.position.set(0, 1.5, 0);
    sun.position.copy(sun.target.position).addScaledVector(sunDirection, -12);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(isTouch ? 1024 : 2048);
    Object.assign(sun.shadow.camera, { left: -5.5, right: 5.5, top: 5.5, bottom: -5.5, near: 5, far: 20 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 3;
    group.add(sun, sun.target);

    // Fake bounce light from the sunlit floor patch.
    const floorHit = windowCenter.clone().addScaledVector(sunDirection, windowCenter.y / -sunDirection.y);
    const bounce = new THREE.PointLight(0xffc78a, 1.6, 6, 2);
    bounce.position.set(floorHit.x, 0.4, floorHit.z);
    group.add(bounce);

    const shaft = createLightShaft(WINDOW, -ROOM.halfDepth - ROOM.wallThickness / 2, sunDirection);
    group.add(shaft);
    const dust = createDust(shaft, new THREE.Box3(new THREE.Vector3(-3, 0, -2.5), new THREE.Vector3(3, 2.6, 2.5)), isTouch ? 160 : 260);
    group.add(dust);

    const props = await loadProps(PROPS, group);

    const lanternLight = new THREE.PointLight(0xffa860, 1.1, 7, 2);
    const LANTERN_INTENSITY = lanternLight.intensity;
    const lanternGlow = glowSprite();
    const lantern = props.find((p) => p.name === 'lantern');
    const box = new THREE.Box3().setFromObject(lantern);
    const center = box.getCenter(new THREE.Vector3());
    center.y = box.min.y + (box.max.y - box.min.y) * 0.45;
    lanternLight.position.copy(center);
    lanternGlow.position.copy(center);
    group.add(lanternLight, lanternGlow);

    return {
      group,
      props,
      bounds: { minX: -ROOM.halfWidth, maxX: ROOM.halfWidth, minZ: -ROOM.halfDepth, maxZ: ROOM.halfDepth },
      obstacles: [{ x: -0.9, z: 0.15, r: 0.35 }], // the center post
      doors: [{ to: 'courtyard', x: 2.75, z: (DOOR.z0 + DOOR.z1) / 2, r: 0.3 }],
      ambience: {
        background: new THREE.Color(0x0b0806),
        fog: new THREE.FogExp2(0x171615, 0.045),
        exposure: 1.2,
        // Reflections are captured from the built room at this point.
        environment: { capture: new THREE.Vector3(0, 1.5, 0) },
        environmentIntensity: 0.5,
      },
      update(dt, time) {
        flicker(lanternLight, LANTERN_INTENSITY, time);
        lanternGlow.material.opacity = lanternLight.intensity / LANTERN_INTENSITY;
        dust.userData.update(time);
      },
    };
  },
};
