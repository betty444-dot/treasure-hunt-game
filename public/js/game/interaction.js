import * as THREE from 'three';

// Hover glow, tap to collect, tap to walk, tap a door.

const glowColor = new THREE.Color(0xffa040);

export function createInteraction({ camera, canvas, controls }) {
  let room = null;
  const raycaster = new THREE.Raycaster();
  raycaster.far = 25;
  const ndc = new THREE.Vector2();

  // Props are pivot groups tagged with userData.def (props.js).
  function propOf(object) {
    while (object && !object.userData.def) {
      if (object === room?.group) return null;
      object = object.parent;
    }
    return object ?? null;
  }

  function pick(clientX, clientY) {
    if (!room) return null;
    ndc.set((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    return raycaster.intersectObject(room.group, true)[0] ?? null;
  }

  function tap(clientX, clientY) {
    const hit = pick(clientX, clientY);
    if (!hit) return null;
    const prop = propOf(hit.object);
    if (prop?.userData.findName && !prop.userData.found) return { type: 'item', prop };
    // doorTo can sit on a parent of the hit mesh (frame, planks).
    for (let o = hit.object; o && o !== room.group; o = o.parent) {
      if ('doorTo' in o.userData) return { type: 'door', to: o.userData.doorTo, point: hit.point };
    }
    if (hit.object.userData.walkable) return { type: 'walk', point: hit.point };
    return null;
  }

  function collect(item) {
    item.userData.found = true;
    item.userData.fade = 0;
    item.userData.baseY = item.position.y;
    item.userData.baseScale = item.scale.x;
    item.userData.materials.forEach((m) => { m.transparent = true; });
    const blob = room.contactShadows.get(item);
    if (blob) blob.material = blob.material.clone(); // shared material; clone so only this one fades
    room.items = room.items.filter((other) => other !== item);
    const i = room.obstacles.findIndex((o) => o.prop === item);
    if (i >= 0) room.obstacles.splice(i, 1);
  }

  let mouse = null;
  canvas.addEventListener('pointermove', (e) => {
    mouse = e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY } : null;
  });
  canvas.addEventListener('pointerleave', () => { mouse = null; });

  function hoveredItem() {
    if (!mouse || controls.state.dragging || !controls.state.enabled) return null;
    const hit = pick(mouse.x, mouse.y);
    if (!hit) return null;
    const prop = propOf(hit.object);
    return prop?.userData.findName && !prop.userData.found ? prop : null;
  }

  // Returns true when the shadow map needs a refresh.
  function update(dt) {
    if (!room) return false;
    const hovered = hoveredItem();
    canvas.style.cursor = hovered ? 'pointer' : (controls.state.dragging ? 'grabbing' : 'grab');

    let shadowsDirty = false;
    for (const prop of room.props) {
      const data = prop.userData;
      if (!data.materials || !prop.parent) continue;
      if (data.found) {
        data.fade = Math.min(1, data.fade + dt * 1.8);
        prop.position.y = data.baseY + data.fade * 0.3;
        prop.scale.setScalar(data.baseScale * (1 + 0.25 * data.fade));
        for (const m of data.materials) {
          m.opacity = 1 - data.fade;
          m.emissive.copy(glowColor);
          m.emissiveIntensity = 0.8 * (1 - data.fade);
        }
        const blob = room.contactShadows.get(prop);
        if (blob) blob.material.opacity = 1 - data.fade;
        shadowsDirty = true;
        if (data.fade >= 1) {
          prop.removeFromParent();
          blob?.removeFromParent();
        }
        continue;
      }
      data.hover += ((prop === hovered ? 1 : 0) - data.hover) * Math.min(1, dt * 10);
      for (const m of data.materials) {
        m.emissive.copy(glowColor);
        m.emissiveIntensity = data.hover * 0.45;
      }
    }
    return shadowsDirty;
  }

  return {
    setRoom(next) { room = next; },
    tap,
    collect,
    update,
  };
}
