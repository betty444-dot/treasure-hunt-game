import * as THREE from 'three';

// The room shell: walls with real thickness, an earthen floor, a pitched
// thatch roof on exposed timber beams, a window and a door. Units are meters.
//
// Why these parts matter for depth:
//  - Thick walls give the window a visible reveal (inner side faces), which
//    the eye reads as solid mass instead of a painted opening.
//  - Beams cross the view at different distances, so when you move they slide
//    past each other (parallax) and past the roof behind them.
//  - The sloped roof creates converging lines (linear perspective).

export const ROOM = {
  halfWidth: 3, // x from -3 to 3
  halfDepth: 2.5, // z from -2.5 to 2.5
  eaveHeight: 2.6,
  ridgeHeight: 3.8,
  wallThickness: 0.3,
};

export const WINDOW = { x0: -1.55, x1: -0.45, y0: 0.95, y1: 2.05 }; // in the back wall (z = -2.5)
export const DOOR = { z0: 0.35, z1: 1.3, height: 2.05 }; // on the right wall (x = 3)

// Planar "box" UVs in meters: each face takes the two axes it is flattest
// along. This keeps texture scale the same on every surface, no matter how
// the geometry was built, so plaster and wood look the right physical size.
function applyBoxUV(geometry, tileSize) {
  geometry = geometry.index ? geometry.toNonIndexed() : geometry;
  geometry.computeVertexNormals();
  const pos = geometry.attributes.position;
  const nor = geometry.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i)), az = Math.abs(nor.getZ(i));
    let u, v;
    if (ax >= ay && ax >= az) { u = pos.getZ(i); v = pos.getY(i); }
    else if (ay >= az) { u = pos.getX(i); v = pos.getZ(i); }
    else { u = pos.getX(i); v = pos.getY(i); }
    uv[i * 2] = u / tileSize;
    uv[i * 2 + 1] = v / tileSize;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geometry;
}

// One PBR material from a Poly Haven texture set (see tools/build-assets.mjs).
function surfaceMaterial(loader, id, maxAnisotropy, extra = {}) {
  const load = (map, srgb) => {
    const t = loader.load(`textures/${id}_${map}.webp`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = maxAnisotropy;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const arm = load('arm', false); // R = ambient occlusion, G = roughness, B = metalness
  return new THREE.MeshStandardMaterial({
    map: load('diff', true),
    normalMap: load('nor_gl', false),
    aoMap: arm,
    roughnessMap: arm,
    metalnessMap: arm,
    roughness: 1,
    metalness: 1, // multiplied by the map's blue channel, which is ~0 for these surfaces
    ...extra,
  });
}

function mesh(geometry, material, { cast = true, receive = true, name } = {}) {
  const m = new THREE.Mesh(geometry, material);
  m.castShadow = cast;
  m.receiveShadow = receive;
  if (name) m.name = name;
  return m;
}

// A flat wall outline extruded to the wall's thickness.
function wallGeometry(shape, tile) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: ROOM.wallThickness, bevelEnabled: false });
  return applyBoxUV(g, tile);
}

export function buildRoom(loader, maxAnisotropy) {
  const { halfWidth: W, halfDepth: D, eaveHeight: H, ridgeHeight: R, wallThickness: T } = ROOM;
  const group = new THREE.Group();
  group.name = 'room';

  const plaster = surfaceMaterial(loader, 'patterned_clay_plaster', maxAnisotropy);
  const floorMat = surfaceMaterial(loader, 'clay_floor_001', maxAnisotropy);
  const thatch = surfaceMaterial(loader, 'thatch_roof_angled', maxAnisotropy);
  const wood = surfaceMaterial(loader, 'rough_wood', maxAnisotropy);
  const doorWood = surfaceMaterial(loader, 'wood_shutter', maxAnisotropy);
  const mat = surfaceMaterial(loader, 'tatami_mat', maxAnisotropy, { color: 0xd9b98a });

  // Floor
  const floor = mesh(applyBoxUV(new THREE.PlaneGeometry(2 * W, 2 * D).rotateX(-Math.PI / 2), 2), floorMat, { cast: false, name: 'floor' });
  floor.userData.walkable = true;
  group.add(floor);

  // Woven floor mat in the middle of the room
  const rug = mesh(applyBoxUV(new THREE.PlaneGeometry(2.2, 1.5).rotateX(-Math.PI / 2), 0.9), mat, { cast: false, name: 'mat' });
  rug.position.set(0.2, 0.004, 0.55);
  rug.userData.walkable = true;
  group.add(rug);

  // Back wall (z = -D) with the window opening
  const back = new THREE.Shape();
  back.moveTo(-W - T, 0); back.lineTo(W + T, 0); back.lineTo(W + T, H); back.lineTo(-W - T, H); back.closePath();
  const hole = new THREE.Path();
  hole.moveTo(WINDOW.x0, WINDOW.y0); hole.lineTo(WINDOW.x1, WINDOW.y0); hole.lineTo(WINDOW.x1, WINDOW.y1); hole.lineTo(WINDOW.x0, WINDOW.y1); hole.closePath();
  back.holes.push(hole);
  const backWall = mesh(wallGeometry(back, 2), plaster, { name: 'wall' });
  backWall.position.z = -D - T;
  group.add(backWall);

  // Front wall (z = +D), behind the player at the start
  const front = new THREE.Shape();
  front.moveTo(-W - T, 0); front.lineTo(W + T, 0); front.lineTo(W + T, H); front.lineTo(-W - T, H); front.closePath();
  const frontWall = mesh(wallGeometry(front, 2), plaster, { name: 'wall' });
  frontWall.position.z = D;
  group.add(frontWall);

  // Side walls are gables: a rectangle with a triangle up to the ridge.
  // They run past the corners into the front and back walls, so the corner
  // joints overlap and no sunlight leaks through a seam.
  const gable = () => {
    const s = new THREE.Shape();
    s.moveTo(-D - T, 0); s.lineTo(D + T, 0); s.lineTo(D + T, H - 0.01); s.lineTo(D, H); s.lineTo(0, R + 0.15); s.lineTo(-D, H); s.lineTo(-D - T, H - 0.01); s.closePath();
    return s;
  };
  const left = mesh(wallGeometry(gable(), 2), plaster, { name: 'wall' });
  left.rotation.y = -Math.PI / 2; // local x -> world z, extrusion -> world -x
  left.position.x = -W;
  group.add(left);
  const right = mesh(wallGeometry(gable(), 2), plaster, { name: 'wall' });
  right.rotation.y = Math.PI / 2; // extrusion -> world +x
  right.position.x = W;
  group.add(right);

  // Roof: two thatch slabs from the eaves (with overhang) up to the ridge.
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

    // Rafters directly under each slab
    for (const x of [-2.6, -1.3, 0, 1.3, 2.6]) {
      const rafter = mesh(applyBoxUV(new THREE.BoxGeometry(0.1, 0.13, length - 0.2), 0.8), wood, { name: 'beam' });
      rafter.rotation.x = side * slope;
      rafter.position.set(x, yUnder - Math.cos(slope) * 0.065, zMid - side * Math.sin(slope) * 0.065);
      group.add(rafter);
    }
  }

  // Ridge beam and tie beams across the room at eave height
  const ridge = mesh(applyBoxUV(new THREE.BoxGeometry(2 * W, 0.22, 0.22), 0.8), wood, { name: 'beam' });
  ridge.position.set(0, R - 0.16, 0);
  group.add(ridge);
  for (const x of [-1.9, 0.1, 2.1]) {
    const tie = mesh(applyBoxUV(new THREE.BoxGeometry(0.17, 0.2, 2 * D + 2 * T), 0.8), wood, { name: 'beam' });
    tie.position.set(x, H - 0.1, 0);
    group.add(tie);
  }
  // A center post holding the ridge: a big vertical in the middle of the room
  // is one of the best parallax cues, because you walk around it.
  const post = mesh(applyBoxUV(new THREE.CylinderGeometry(0.09, 0.11, R - 0.27, 10), 0.8), wood, { name: 'beam' });
  post.position.set(-0.9, (R - 0.27) / 2, 0.15);
  post.userData.obstacleRadius = 0.35;
  group.add(post);

  // Window frame (inside face) and a cross mullion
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

  // Door (closed) set into the right wall, with a frame
  const doorWidth = DOOR.z1 - DOOR.z0;
  const doorZ = (DOOR.z0 + DOOR.z1) / 2;
  const door = mesh(applyBoxUV(new THREE.BoxGeometry(0.06, DOOR.height, doorWidth), 1.0), doorWood, { name: 'door' });
  door.position.set(W - 0.02, DOOR.height / 2, doorZ);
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

  // Bright daylight seen through the window. Values above 1 are allowed
  // because tone mapping compresses them: it reads as an over-exposed outdoors.
  const outside = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 4),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.7, 2.0), fog: false })
  );
  outside.position.set(cx, 1.6, -D - T - 1.5);
  outside.name = 'outside';
  group.add(outside);

  return group;
}
