import * as THREE from 'three';

// Shared material helpers for every room.

// Box-projected UVs in meters, so texture scale matches on every surface.
export function applyBoxUV(geometry, tileSize) {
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

// Texture sets come from tools/build-assets.mjs.
export function surfaceMaterial(loader, id, maxAnisotropy, extra = {}) {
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

// Shared by the House and Hall. The tint takes the warm texture (linear mean 0.175, 0.151, 0.130) to a cool dark grey.
export function stoneWallMaterial(loader, maxAnisotropy) {
  return surfaceMaterial(loader, 'stone_wall_04', maxAnisotropy, { color: 0xb4c6de });
}

export function mesh(geometry, material, { cast = true, receive = true, name } = {}) {
  const m = new THREE.Mesh(geometry, material);
  m.castShadow = cast;
  m.receiveShadow = receive;
  if (name) m.name = name;
  return m;
}

// Textiles inspired by kente (Ghana) and bògòlanfini/mudcloth (Mali); pattern studies, not copies of specific cloths.

function canvasTexture(canvas, repeat = 1) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.setScalar(repeat);
  t.anisotropy = 4;
  return t;
}

// Seeded so each pattern is the same on every visit.
function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function weaveNoise(ctx, size, rand, strength = 0.12) {
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const thread = ((x + y) & 1 ? 1 : -1) * 0.04 + (rand() - 0.5) * strength;
      d[i] = Math.max(0, Math.min(255, d[i] * (1 + thread)));
      d[i + 1] = Math.max(0, Math.min(255, d[i + 1] * (1 + thread)));
      d[i + 2] = Math.max(0, Math.min(255, d[i + 2] * (1 + thread)));
    }
  }
  ctx.putImageData(img, 0, 0);
}

export function kenteTexture(seed = 1, size = 256) {
  const rand = random(seed);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const palette = ['#e0a92a', '#1f6b3a', '#b3261e', '#151515', '#e0a92a', '#2a4f9e'];
  const strips = 4;
  const sw = size / strips;
  for (let s = 0; s < strips; s++) {
    const x = s * sw;
    let y = 0;
    let block = 0;
    while (y < size) {
      const h = sw * (block % 2 ? 0.55 : 1);
      const base = palette[(s + block) % palette.length];
      ctx.fillStyle = base;
      ctx.fillRect(x, y, sw, h);
      if (block % 2 === 0) {
        ctx.fillStyle = palette[(s + block + 2) % palette.length];
        for (let k = 0; k < 4; k++) ctx.fillRect(x, y + h * (0.15 + k * 0.22), sw, h * 0.06);
        ctx.fillStyle = palette[(s + block + 3) % palette.length];
        ctx.fillRect(x + sw * 0.38, y + h * 0.3, sw * 0.24, h * 0.4);
      } else {
        ctx.fillStyle = palette[(s + block + 1) % palette.length];
        for (let k = 0; k < 5; k++) ctx.fillRect(x + sw * (0.1 + k * 0.18), y, sw * 0.06, h);
      }
      y += h;
      block++;
    }
    // the seam between two sewn strips
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(x, 0, 1.5, size);
  }
  weaveNoise(ctx, size, rand);
  return canvasTexture(c);
}

export function mudclothTexture(seed = 2, size = 256, { ground = '#3b2418', ink = '#e8dcc0' } = {}) {
  const rand = random(seed);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.lineCap = 'round';
  const rows = 4;
  const rh = size / rows;
  for (let r = 0; r < rows; r++) {
    const y0 = r * rh;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, y0 + 2); ctx.lineTo(size, y0 + 2); ctx.stroke();
    const kind = r % 4;
    const n = 6;
    for (let i = 0; i < n; i++) {
      const cx = (i + 0.5) * (size / n), cy = y0 + rh / 2;
      const s = rh * 0.28;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      if (kind === 0) { // dots
        for (let k = 0; k < 4; k++) ctx.arc(cx + (k % 2 ? s : -s) * 0.6, cy + (k < 2 ? s : -s) * 0.6, 2.6, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === 1) { // zig-zag
        ctx.moveTo(cx - s, cy + s * 0.5);
        ctx.lineTo(cx - s / 2, cy - s * 0.5); ctx.lineTo(cx, cy + s * 0.5); ctx.lineTo(cx + s / 2, cy - s * 0.5); ctx.lineTo(cx + s, cy + s * 0.5);
        ctx.stroke();
      } else if (kind === 2) { // diamond with a center dot
        ctx.moveTo(cx, cy - s); ctx.lineTo(cx + s, cy); ctx.lineTo(cx, cy + s); ctx.lineTo(cx - s, cy); ctx.closePath();
        ctx.stroke();
        ctx.beginPath(); ctx.arc(cx, cy, 2.4, 0, Math.PI * 2); ctx.fill();
      } else { // crosses
        ctx.moveTo(cx - s * 0.6, cy); ctx.lineTo(cx + s * 0.6, cy); ctx.moveTo(cx, cy - s * 0.6); ctx.lineTo(cx, cy + s * 0.6);
        ctx.stroke();
      }
    }
  }
  // hand-painted look: uneven ink
  const img = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const k = 0.9 + rand() * 0.2;
    img.data[i] *= k; img.data[i + 1] *= k; img.data[i + 2] *= k;
  }
  ctx.putImageData(img, 0, 0);
  weaveNoise(ctx, size, rand, 0.08);
  return canvasTexture(c);
}

export function clothMaterial(texture, extra = {}) {
  return new THREE.MeshStandardMaterial({ map: texture, roughness: 0.92, metalness: 0, side: THREE.DoubleSide, ...extra });
}

// Coiled-grass basketry in colored bands, after Ethiopian mesob baskets. Rows run around the basket (u).
export function mesobTexture(seed = 1, size = 256) {
  const rand = random(seed);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#d6b36a';
  ctx.fillRect(0, 0, size, size);
  const colors = ['#a8322a', '#2f6b3a', '#5b2d5e', '#e0b03a', '#1c1c1c'];
  const band = size / 8;
  for (let b = 1; b < 8; b += 2) {
    const y = b * band;
    ctx.fillStyle = colors[(b + seed) % colors.length];
    if (b % 4 === 1) {
      ctx.fillRect(0, y + band * 0.3, size, band * 0.4);
    } else {
      // triangles pointing up and down, the classic mesob band
      const n = 8, w = size / n;
      for (let k = 0; k < n; k++) {
        ctx.beginPath();
        ctx.moveTo(k * w, y + band); ctx.lineTo(k * w + w / 2, y); ctx.lineTo(k * w + w, y + band);
        ctx.fill();
      }
    }
  }
  // coil ridges: a slightly darker line every few pixels
  ctx.fillStyle = 'rgba(60,40,10,0.18)';
  for (let y = 0; y < size; y += 4) ctx.fillRect(0, y, size, 1);
  weaveNoise(ctx, size, rand, 0.1);
  return canvasTexture(c);
}

// Carved geometric relief (nested diamonds in a zig-zag border): a color map with shaded grooves and a matching normal map.
export function reliefTextures(size = 256, { color = [196, 122, 76], depth = 6 } = {}) {
  const tri = (t) => Math.abs((((t % 1) + 1) % 1) * 2 - 1); // triangle wave: sloped cuts, as with a chisel
  const height = (x, y) => {
    const u = (((x % size) + size) % size) / size, v = (((y % size) + size) % size) / size;
    const border = Math.min(u, v, 1 - u, 1 - v);
    if (border < 0.1) return tri((u + v) * 6) * Math.min(1, (0.1 - border) * 40);
    return tri((Math.abs(u - 0.5) + Math.abs(v - 0.5)) * 5);
  };
  const normal = new Uint8Array(size * size * 4);
  const albedo = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (height(x + 1, y) - height(x - 1, y)) * depth;
      const dy = (height(x, y + 1) - height(x, y - 1)) * depth;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      normal[i] = (-dx / len * 0.5 + 0.5) * 255;
      normal[i + 1] = (dy / len * 0.5 + 0.5) * 255;
      normal[i + 2] = (1 / len * 0.5 + 0.5) * 255;
      normal[i + 3] = 255;
      const shade = 0.55 + 0.45 * height(x, y); // grooves collect dirt
      for (let k = 0; k < 3; k++) albedo[i + k] = color[k] * shade;
      albedo[i + 3] = 255;
    }
  }
  const texture = (data, srgb) => {
    const t = new THREE.DataTexture(data, size, size);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: texture(albedo, true), normalMap: texture(normal, false) };
}
