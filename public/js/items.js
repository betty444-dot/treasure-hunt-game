import * as THREE from 'three';

// Hidden items: flat PNG cutouts placed inside the room.
// `position` is the original hand-tuned spot from the old sphere panorama
// (bg.jpg). The room is now a cylinder that only covers about ±23° vertically,
// so placeItem() keeps each item's direction and distance but squeezes its
// elevation into that band. `roll` is the small tilt each item had before.
export const ITEMS = [
  { name: "Candlestick", texture: "items/candlestick.png", size: [86,121], scale: [0.6,0.45], position: [-170,-7,230], roll: -0.05 },
  { name: "Vase", texture: "items/vase.png", size: [113,100], scale: [0.7,0.8], position: [-130,-180,280], roll: 0.12 },
  { name: "Rake", texture: "items/fireplace_tools.png", size: [146,293], scale: [0.3,0.3], position: [-20,-140,180], roll: 0 },
  { name: "Telephone", texture: "items/telepfone.png", size: [142,212], scale: [0.3,0.3], position: [40,-140,130], roll: 0 },
  { name: "Oil Lamp", texture: "items/oil_lamp.png", size: [86,203], scale: [0.3,0.3], position: [110,-130,130], roll: -0.9 },
  { name: "Horse", texture: "items/horse.png", size: [309,247], scale: [0.5,0.5], position: [-180,-180,80], roll: 0.35 },
  { name: "Spider", texture: "items/spider_web.png", size: [92,65], scale: [0.5,0.5], position: [-320,75,70], roll: 0.35 },
  { name: "Group", texture: "items/group.png", size: [175,157], scale: [0.32,0.32], position: [-190,-80,5], roll: 0.16 },
  { name: "Teapot", texture: "items/teapot.png", size: [109,146], scale: [0.3,0.3], position: [-130,-80,-10], roll: 0.16 },
  { name: "Wood", texture: "items/wood.png", size: [395,197], scale: [0.3,0.3], position: [-210,-205,230], roll: -0.6 },
  { name: "Clock", texture: "items/clock.png", size: [43,44], scale: [1,1], position: [-360,-205,280], roll: -0.6 },
  { name: "Bucket", texture: "items/bucket.png", size: [182,228], scale: [0.45,0.5], position: [200,-210,30], roll: -0.2 },
  { name: "Book", texture: "items/book.png", size: [135,53], scale: [0.5,0.5], position: [-300,-120,-240], roll: 0.3 },
  { name: "Lamp", texture: "items/lamp.png", size: [1311,911], scale: [0.07,0.07], position: [-215,-30,-192], roll: 0.14 },
  { name: "Teddy", texture: "items/teddy.png", size: [115,118], scale: [1,1], position: [420,-225,-200], roll: 0 },
  { name: "Bat", texture: "items/bat.png", size: [30,30], scale: [1,1], position: [110,100,-190], roll: 0 },
  { name: "Ball", texture: "items/ball.png", size: [40,40], scale: [1,1], position: [-150,-120,-190], roll: 0 },
  { name: "Poster", texture: "items/poster.png", size: [461,345], scale: [0.1,0.1], position: [-90,-3,-190], roll: -0.01 },
  { name: "Old clock", texture: "items/clock_old.png", size: [40,40], scale: [1,1], position: [105,-35,-210], roll: 0 },
  { name: "Old frame", texture: "items/stew.png", size: [40,40], scale: [1,1], position: [250,-40,-200], roll: 0 },
  { name: "Frame", texture: "items/frame.png", size: [191,216], scale: [0.35,0.4], position: [10,-165,-190], roll: -0.01 },
  { name: "Cup", texture: "items/cup.png", size: [65,65], scale: [0.4,0.4], position: [120,-165,-190], roll: -0.01 },
  { name: "Lock", texture: "items/lock.png", size: [123,91], scale: [0.2,0.35], position: [80,-165,-70], roll: -0.01 },
];

const ELEVATION_SQUEEZE = 1 / 3; // -57°..+24° becomes about -19°..+8°

function placeItem(mesh, [x, y, z], roll) {
  const horizontal = Math.hypot(x, z);
  const distance = Math.hypot(horizontal, y);
  const azimuth = Math.atan2(z, x);
  const elevation = Math.atan2(y, horizontal) * ELEVATION_SQUEEZE;
  mesh.position.set(
    distance * Math.cos(elevation) * Math.cos(azimuth),
    distance * Math.sin(elevation),
    distance * Math.cos(elevation) * Math.sin(azimuth)
  );
  mesh.lookAt(0, 0, 0); // a plane's front (+z) now faces the player
  mesh.rotateZ(roll);
}

// Builds every item mesh, adds it to the scene, and returns the list.
// Each mesh gets a hidden additive "glow" child used for the hover effect.
export function createItems(scene, loader, maxAnisotropy) {
  return ITEMS.map((def) => {
    const texture = loader.load(def.texture);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = maxAnisotropy;

    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      side: THREE.DoubleSide,
    });
    const geometry = new THREE.PlaneGeometry(def.size[0], def.size[1]);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = def.name;
    mesh.scale.set(def.scale[0], def.scale[1], 1);
    placeItem(mesh, def.position, def.roll);

    // Glow: the same silhouette, drawn slightly larger and behind the item,
    // with additive blending so it brightens whatever is behind it.
    const glow = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        map: texture,
        color: 0xffb347,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    glow.scale.setScalar(1.15);
    glow.position.z = -0.5;
    glow.raycast = () => {}; // never block clicks
    mesh.add(glow);

    mesh.userData = { glow, hover: 0, found: false, fade: 0, baseScale: mesh.scale.clone() };
    scene.add(mesh);
    return mesh;
  });
}
