import * as THREE from 'three';
import { createLoaders, disposeTree, textureMemoryMB } from './assets.js';
import { loadProps } from './props.js';
import { addContactShadows } from './effects.js';

// Room manager: loads rooms on demand, preloads neighbors off-scene and disposes the room you leave.

export const ROOM_MODULES = {
  house: () => import('./rooms/house.js'),
  courtyard: () => import('./rooms/courtyard.js'),
  veranda: () => import('./rooms/veranda.js'),
  hall: () => import('./rooms/hall.js'),
};

export function createWorld({ renderer, scene, camera, controls, hud, interaction, timer, isTouch, onAllFound }) {
  const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const loading = new Map(); // id -> Promise<room>
  const visited = new Set();
  const found = new Set(); // "roomId:key" of every collected item
  let current = null;
  let busy = false;
  let doorsArmed = true;
  let preloadTimer = null;

  async function build(id, onProgress) {
    const def = (await ROOM_MODULES[id]()).default;
    const loaders = createLoaders(onProgress);
    const room = await def.build({
      loaders, renderer, isTouch, maxAnisotropy,
      loadProps: (defs, parent) => loadProps(defs, loaders.gltf, parent),
    });
    await loaders.done();
    room.def = def;
    room.id = id;

    // Items get their own materials so hover glow doesn't light up props that share them.
    room.items = [];
    for (const prop of room.props) {
      if (!prop.userData.findName) continue;
      if (found.has(`${id}:${prop.name}`)) {
        prop.removeFromParent();
        continue;
      }
      const materials = [];
      prop.traverse((child) => {
        if (!child.isMesh) return;
        child.material = child.material.clone();
        materials.push(child.material);
      });
      Object.assign(prop.userData, { materials, hover: 0, found: false });
      room.items.push(prop);
    }
    const standing = room.props.filter((p) => p.parent);
    room.contactShadows = addContactShadows(room.group, standing);

    room.obstacles = [...(room.obstacles ?? [])];
    const box = new THREE.Box3(), size = new THREE.Vector3(), center = new THREE.Vector3();
    for (const prop of standing) {
      const { def: entry, onFloor } = prop.userData;
      if (!onFloor || entry.obstacle === false) continue;
      box.setFromObject(prop).getSize(size);
      box.getCenter(center);
      const r = entry.obstacle ?? Math.max(size.x, size.z) / 2 * 0.85;
      if (r > 0.12) room.obstacles.push({ x: center.x, z: center.z, r, prop });
    }
    return room;
  }

  function load(id, onProgress) {
    if (!loading.has(id)) {
      const promise = build(id, onProgress);
      loading.set(id, promise);
      promise.catch(() => loading.delete(id));
    }
    return loading.get(id);
  }

  function dispose(room) {
    room.group.removeFromParent();
    disposeTree(room.group);
    // collected items were taken out of the group; free them too
    for (const prop of room.props) if (!prop.parent) disposeTree(prop);
    room.envTarget?.dispose();
    loading.delete(room.id);
  }

  function preloadNeighbors() {
    if (!current) return;
    for (const door of current.doors) {
      if (door.to && door.to !== current.id) load(door.to).catch((err) => console.error(err));
    }
  }

  function applyAmbience(room) {
    const a = room.ambience;
    scene.background = a.background ?? null;
    scene.backgroundIntensity = a.backgroundIntensity ?? 1;
    scene.backgroundBlurriness = a.backgroundBlurriness ?? 0;
    scene.backgroundRotation.set(0, a.skyRotation ?? 0, 0);
    scene.environmentRotation.set(0, a.skyRotation ?? 0, 0);
    scene.fog = a.fog ?? null;
    renderer.toneMappingExposure = a.exposure ?? 1;
    scene.environmentIntensity = a.environmentIntensity ?? 1;

    const pmrem = new THREE.PMREMGenerator(renderer);
    if (a.environment?.isTexture) {
      room.envTarget = pmrem.fromEquirectangular(a.environment);
    } else if (a.environment?.capture) {
      scene.environment = null;
      renderer.shadowMap.needsUpdate = true;
      room.envTarget = pmrem.fromScene(scene, 0.03, 0.1, 30, { position: a.environment.capture });
    }
    pmrem.dispose();
    scene.environment = room.envTarget?.texture ?? null;
    renderer.shadowMap.needsUpdate = true;
  }

  function activate(room, from) {
    scene.add(room.group);
    current = room;
    controls.setWorld({ bounds: room.bounds, obstacles: room.obstacles });
    const spot = room.def.entrances[from] ?? room.def.entrances.start;
    controls.teleport(spot.x, spot.z, spot.yaw ?? 0, spot.pitch ?? -0.05);
    if (spot.lookAt) controls.lookAt(...spot.lookAt);
    controls.update(0);
    applyAmbience(room);
    interaction.setRoom(room);
    hud.setRoom(room.id);
    doorsArmed = false;

    // Free preloaded rooms that are no longer one door away.
    for (const [otherId, promise] of loading) {
      if (otherId === room.id || room.doors.some((d) => d.to === otherId)) continue;
      loading.delete(otherId);
      promise.then(dispose, () => {});
    }

    clearTimeout(preloadTimer);
    // Let the new room settle before downloading its neighbors.
    preloadTimer = setTimeout(() => {
      (window.requestIdleCallback ?? ((f) => setTimeout(f, 0)))(preloadNeighbors);
    }, 1500);
  }

  async function enter(id, from = 'start') {
    if (busy) return;
    busy = true;
    controls.state.enabled = false;
    try {
      if (current) {
        await hud.fade(true);
        const next = load(id, (f) => hud.fadeProgress(f));
        const room = await next;
        dispose(current);
        activate(room, from);
        renderer.compile(scene, camera);
      } else {
        const room = await load(id, (f) => hud.setProgress(f));
        activate(room, from);
      }
      const firstVisit = !visited.has(id);
      visited.add(id);
      if (firstVisit && from !== 'start') {
        timer.addTime(120);
        hud.toast(`${current.def.title} · +2:00`);
      } else if (from !== 'start') {
        hud.toast(current.def.title);
      }
      await hud.fade(false);
    } finally {
      busy = false;
      controls.state.enabled = true;
    }
  }

  const player = () => controls.state.position;

  function doorAt(to) {
    return current?.doors.find((d) => d.to === to);
  }

  function update(dt, time) {
    if (!current) return;
    current.update?.(dt, time);
    if (busy) return;
    const p = player();
    let nearAny = false;
    for (const door of current.doors) {
      const near = Math.hypot(p.x - door.x, p.y - door.z) < door.r;
      nearAny ||= near;
      if (near && doorsArmed && door.to) {
        enter(door.to, current.id).catch((err) => console.error(err));
        return;
      }
    }
    // Re-arm only after stepping off every door, so arriving on one doesn't bounce you back.
    if (!nearAny) doorsArmed = true;
  }

  return {
    enter,
    update,
    get current() { return current; },

    tap(clientX, clientY) {
      if (busy) return;
      const action = interaction.tap(clientX, clientY);
      if (!action) return;
      if (action.type === 'item') {
        const item = action.prop;
        interaction.collect(item);
        found.add(`${current.id}:${item.name}`);
        hud.markFound(current.id, item.name);
        if (hud.allFound) onAllFound?.();
      } else if (action.type === 'walk') {
        controls.walkTo(action.point.x, action.point.z);
      } else if (action.type === 'door') {
        const door = doorAt(action.to);
        if (!door) {
          hud.toast(action.to === null ? 'This door is locked' : 'Coming soon');
          return;
        }
        doorsArmed = true;
        controls.walkTo(door.x, door.z);
      }
    },

    // For the ?debug readout.
    stats() {
      return {
        room: current?.id,
        textureMB: current ? Math.round(textureMemoryMB(current.group)) : 0,
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        loaded: [...loading.keys()],
      };
    },
  };
}
