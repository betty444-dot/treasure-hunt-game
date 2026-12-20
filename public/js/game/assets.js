import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// Loading and disposing room assets.

const hdrCache = new Map(); // sky HDRs are shared by rooms; userData.shared keeps disposeTree off them

export function createLoaders(onProgress) {
  const manager = new THREE.LoadingManager();
  const done = new Promise((resolve) => { manager.onLoad = resolve; });
  manager.onProgress = (_url, loaded, total) => onProgress?.(loaded / total);
  manager.onError = (url) => console.error('Failed to load', url);
  // Without a pending item, a room with nothing to download never fires onLoad.
  manager.itemStart('room');
  return {
    manager,
    texture: new THREE.TextureLoader(manager),
    gltf: new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder),
    hdr(url) {
      if (!hdrCache.has(url)) {
        hdrCache.set(url, new HDRLoader(manager).loadAsync(url).then((t) => {
          t.mapping = THREE.EquirectangularReflectionMapping;
          t.userData.shared = true;
          return t;
        }));
      }
      return hdrCache.get(url);
    },
    done() {
      manager.itemEnd('room');
      return done;
    },
  };
}

export function disposeTree(root) {
  const textures = new Set();
  const materials = new Set();
  root.traverse((object) => {
    if (object.geometry) object.geometry.dispose();
    const list = Array.isArray(object.material) ? object.material : [object.material];
    for (const m of list) if (m) materials.add(m);
    if (object.isLight && object.shadow?.map) object.shadow.map.dispose();
  });
  for (const m of materials) {
    for (const value of Object.values(m)) if (value?.isTexture) textures.add(value);
    if (m.uniforms) for (const u of Object.values(m.uniforms)) if (u.value?.isTexture) textures.add(u.value);
    m.dispose();
  }
  for (const t of textures) if (!t.userData.shared) t.dispose();
}

// Debug estimate: uncompressed RGBA plus a third for mipmaps.
export function textureMemoryMB(root) {
  const seen = new Set();
  let bytes = 0;
  root.traverse((object) => {
    const list = Array.isArray(object.material) ? object.material : [object.material];
    for (const m of list) {
      if (!m) continue;
      for (const value of Object.values(m)) {
        if (!value?.isTexture || seen.has(value)) continue;
        seen.add(value);
        const img = value.image;
        const w = img?.width ?? img?.data?.width ?? 0, h = img?.height ?? img?.data?.height ?? 0;
        const bpp = value.type === THREE.FloatType ? 16 : value.type === THREE.HalfFloatType ? 8 : 4;
        bytes += w * h * bpp * (value.generateMipmaps === false ? 1 : 4 / 3);
      }
    }
  });
  return bytes / 1048576;
}
