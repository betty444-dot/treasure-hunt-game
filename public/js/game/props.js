import * as THREE from 'three';

// Every model in the room. All are CC0 from Poly Haven (see CREDITS.md),
// stored in public/models/<id>.glb by tools/build-assets.mjs. Sizes are real
// meters. Room: x -3..3, z -2.5..2.5, floor y = 0.
//
// Placement:
//   x, z       position on the floor plan
//   rotY       turn around the vertical axis (radians)
//   on         sit on top of another prop (its `key`); the height is found by
//              casting a ray straight down onto that prop's surface
//   from       start height for that ray, so an item can sit on a lower shelf
//   tilt       extra rotation [x, y, z], e.g. to lay something flat
//   find       the name shown in the item list; marks it as a hidden item
export const PROPS = [
  // Furniture and decor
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

  // Hidden items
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
  { key: 'plate', id: 'carved_wooden_plate', on: 'shelf', from: 0.75, x: 1.6, z: -2.2, rotY: 0, tilt: [1.25, 0, 0], find: 'Carved plate' },
];

const down = new THREE.Vector3(0, -1, 0);

// Height of the surface under (x, z) on a support object, by raycasting down.
function surfaceHeight(support, x, z, fromY) {
  const box = new THREE.Box3().setFromObject(support);
  const start = new THREE.Vector3(x, fromY ?? box.max.y + 0.2, z);
  const hit = new THREE.Raycaster(start, down, 0, 5).intersectObject(support, true)[0];
  return hit ? hit.point.y : box.max.y;
}

// Loads all models in parallel, then places them in order (supports first).
export async function loadProps(gltfLoader, scene) {
  const ids = [...new Set(PROPS.map((p) => p.id))];
  const gltfs = new Map(await Promise.all(ids.map(async (id) => [id, await gltfLoader.loadAsync(`models/${id}.glb`)])));
  const used = new Set();

  const placed = new Map();
  for (const def of PROPS) {
    const source = gltfs.get(def.id).scene;
    // The first use of a model takes the original; later uses get a clone
    // that shares geometry and textures (no extra download or GPU memory).
    const object = used.has(def.id) ? source.clone(true) : source;
    used.add(def.id);
    object.name = def.key;
    object.rotation.set(...(def.tilt ?? [0, 0, 0]));
    const pivot = new THREE.Group(); // pivot handles turn + position; tilt stays on the model
    pivot.name = def.key;
    pivot.add(object);
    pivot.rotation.y = def.rotY ?? 0;
    pivot.scale.setScalar(def.scale ?? 1);

    object.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });

    // Tilted items (watch, plate) have their lowest point below the origin;
    // lift them so they rest on the surface instead of sinking into it.
    pivot.updateMatrixWorld(true);
    const lift = -new THREE.Box3().setFromObject(pivot).min.y;

    let y = def.y ?? 0;
    if (def.on) {
      const support = placed.get(def.on);
      support.updateMatrixWorld(true);
      y = surfaceHeight(support, def.x, def.z, def.from);
    }
    pivot.position.set(def.x, y + lift, def.z);
    pivot.userData = { def, findName: def.find ?? null, onFloor: !def.on && def.y === undefined };
    scene.add(pivot);
    placed.set(def.key, pivot);
  }
  return [...placed.values()];
}
