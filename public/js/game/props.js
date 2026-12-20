import * as THREE from 'three';

// Places a room's prop table (models/<id>.glb, meters, floor at y = 0).
// on: key of the prop to rest on, found by a ray cast down. from: ray start height, to reach a lower shelf.
// sink: with `on`, rest this far below the support's top instead (flowers in a vase, fruit in a basket).
// tilt: rotation of the model inside its pivot. find: item label; marks the prop as collectable.

const down = new THREE.Vector3(0, -1, 0);

function surfaceHeight(support, x, z, fromY) {
  const box = new THREE.Box3().setFromObject(support);
  const start = new THREE.Vector3(x, fromY ?? box.max.y + 0.2, z);
  const hit = new THREE.Raycaster(start, down, 0, 5).intersectObject(support, true)[0];
  return hit ? hit.point.y : box.max.y;
}

// A prop's `on` support must come earlier in `defs`.
export async function loadProps(defs, gltfLoader, parent) {
  const ids = [...new Set(defs.map((p) => p.id))];
  const gltfs = new Map(await Promise.all(ids.map(async (id) => [id, await gltfLoader.loadAsync(`models/${id}.glb`)])));
  const used = new Set();

  const placed = new Map();
  for (const def of defs) {
    const source = gltfs.get(def.id).scene;
    // Clones share geometry and textures with the original.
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
        child.castShadow = def.shadow !== false;
        child.receiveShadow = true;
      }
    });

    // Tilted models dip below their origin; lift them onto the surface.
    pivot.updateMatrixWorld(true);
    const lift = -new THREE.Box3().setFromObject(pivot).min.y;

    let y = def.y ?? 0;
    if (def.on) {
      const support = placed.get(def.on);
      support.updateWorldMatrix(true, true);
      y = def.sink !== undefined
        ? new THREE.Box3().setFromObject(support).max.y - def.sink
        : surfaceHeight(support, def.x, def.z, def.from);
    }
    pivot.position.set(def.x, y + lift, def.z);
    pivot.userData = { def, findName: def.find ?? null, onFloor: !def.on && def.y === undefined };
    parent.add(pivot);
    placed.set(def.key, pivot);
  }
  return [...placed.values()];
}
