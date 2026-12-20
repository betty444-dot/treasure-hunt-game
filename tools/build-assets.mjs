// Downloads the game's CC0 assets, prepares the hand-downloaded Sketchfab models, and compresses them for the web.
// Run: node tools/build-assets.mjs (Node 18+, unzip, network). Commit the outputs in public/.
// Tools run through npx so Vercel never installs them; downloads are cached in tools/.cache.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, 'tools', '.cache');
const MODELS_OUT = join(ROOT, 'public', 'models');
const TEXTURES_OUT = join(ROOT, 'public', 'textures');
const HDRI_OUT = join(ROOT, 'public', 'hdri');
const API = 'https://api.polyhaven.com';
const AMBIENTCG = 'https://ambientcg.com/api/v2/full_json';
const GLTF_TRANSFORM = ['--yes', '@gltf-transform/cli@4.2.1'];
const SHARP = ['--yes', 'sharp-cli@5.1.0'];

// `size` caps texture px; `simplify` is the share of vertices kept (the quiver tree scan has ~150k triangles).
export const MODELS = [
  // House: furniture and decor
  { id: 'wooden_table_02', size: 512 },
  { id: 'wooden_stool_02', size: 512 },
  { id: 'wooden_bookshelf_worn', size: 512 },
  { id: 'painted_wooden_bench', size: 512 },
  { id: 'throw_pillows_01', size: 512 },
  { id: 'spinning_wheel_01', size: 512 },
  { id: 'treasure_chest', size: 512 },
  { id: 'wicker_basket_02', size: 512 },
  { id: 'planter_pot_clay', size: 512 },
  { id: 'potted_plant_04', size: 512 },
  { id: 'wooden_lantern_01', size: 256 },
  // House: hidden items
  { id: 'carved_wooden_elephant', size: 256 },
  { id: 'lion_head', size: 256 },
  { id: 'sungka_board', size: 512 },
  { id: 'wooden_bowl_01', size: 256 },
  { id: 'ceramic_pot', size: 256 },
  { id: 'brass_pot_01', size: 256 },
  { id: 'vintage_oil_lamp', size: 256 },
  { id: 'wooden_candlestick', size: 256 },
  { id: 'wooden_spoon', size: 256 },
  { id: 'vintage_pocket_watch', size: 256 },
  { id: 'wicker_basket_01', size: 256 },
  { id: 'carved_wooden_plate', size: 256 },

  // Courtyard: plants. Poly Haven plant files hold several variants; `variant` keeps the matching nodes.
  { id: 'quiver_tree_02', size: 512, simplify: 0.15 },
  { id: 'pachira_aquatica_01', size: 512, simplify: 0.6, variant: '_a$' },
  { id: 'calathea_orbifolia_01', size: 512, variant: '_a$' },
  { id: 'anthurium_botany_01', size: 512, variant: '01_a$' },
  { id: 'fern_02', size: 512, variant: '_b$' },
  { id: 'shrub_03', size: 512, variant: '_a$' },
  { id: 'flower_gazania', size: 256, simplify: 0.5, variant: '_(a|b|f|g)_LOD0$' }, // a 2 × 2 flower bed
  // Courtyard: decor
  { id: 'ceramic_vase_02', size: 512 },
  // Courtyard: hidden items
  { id: 'metal_jug', size: 256 },
  { id: 'food_pomegranate_01', size: 256, simplify: 0.3 },
  { id: 'ceramic_vase_03', size: 256 },
  { id: 'brass_vase_04', size: 256 },
  { id: 'wooden_bowl_02', size: 256 },
  { id: 'pot_enamel_01', size: 256 },
  { id: 'lambis_shell', size: 256 },

  // Veranda: furniture and decor
  { id: 'painted_wooden_sofa', size: 512 },
  { id: 'painted_wooden_table', size: 512 },
  // Veranda: hidden items
  { id: 'bananas', size: 256, simplify: 0.25, variant: '_bunch$' },
  { id: 'food_avocado_01', size: 256, simplify: 0.3 },
  { id: 'food_ginger_01', size: 256 },
  { id: 'food_lime_01', size: 256, simplify: 0.3 },
  { id: 'sungka_board_02', size: 512, simplify: 0.3 },
  { id: 'brass_vase_01', size: 256, simplify: 0.5 },
  { id: 'ceramic_vase_01', size: 256 },

  // Hall: decor
  { id: 'lantern_chandelier_01', size: 512 },
  // Hall: hidden items
  { id: 'brass_diya_lantern', size: 256, simplify: 0.5 },
  { id: 'brass_pan_01', size: 256 },
  { id: 'antique_ceramic_vase_01', size: 256 },
  { id: 'brass_vase_03', size: 256 },

  // Decor shared by all rooms
  { id: 'brass_pot_02', size: 256 },
  { id: 'ceramic_vase_04', size: 256 },
  { id: 'food_lychee_01', size: 256, simplify: 0.3 },
];

// Sketchfab needs a login, so these are downloaded by hand into tools/.cache/sketchfab/.
// Title, author and license are read from the file; `height` or `length` (longest side) is the real size in meters.
export const SKETCHFAB = [
  // Courtyard: hidden items
  { id: 'zeer', file: 'traditional_sudanese_zeer.glb', size: 256, simplify: 0.3, height: 0.55 },
  { id: 'calabash_bowl', file: 'calabash_bowl.glb', size: 256, simplify: 0.15, height: 0.16 },
  { id: 'sifting_basket', file: '1915.464_sifting_basket.glb', size: 512, simplify: 0.08, length: 0.45, opaque: true },
  { id: 'marmite', file: 'marmite_de_cuisine_traditionnel_3d_-_low_poly.glb', size: 256, length: 0.4 },
  // Veranda: hidden items
  { id: 'djembe', file: 'djembe__african_instrument.glb', size: 512, height: 0.6 },
  { id: 'djembe_scan', file: 'djembe_-_african_drum_-_scan.glb', size: 512, simplify: 0.15, height: 0.45 },
  { id: 'kora', file: 'kora__african_instrument.glb', size: 256, length: 1.2 },
];

const SKETCHFAB_LICENSES = {
  'CC-BY-4.0': { license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/' },
  'CC0-1.0': { license: 'CC0 1.0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' },
};

// arm = R AO, G roughness, B metalness. `detail` is a smaller normal/ARM size (1024² ≈ 5.6 MB of GPU memory, 512² ≈ 1.4 MB).
export const SURFACES = [
  // House and Hall
  { id: 'stone_wall_04', size: 1024, detail: 512 },
  { id: 'clay_floor_001', size: 1024, detail: 512 },
  { id: 'thatch_roof_angled', size: 1024, detail: 512 },
  { id: 'rough_wood', size: 512 },
  { id: 'wood_shutter', size: 512 },
  { id: 'tatami_mat', size: 512 },
  // Courtyard
  { id: 'patterned_clay_wall', size: 1024, detail: 512 },
  { id: 'dirt_floor', size: 1024, detail: 512 },
  { id: 'terracotta_floor_tiles', size: 512 },
  { id: 'clay_roof_tiles_02', size: 512 },
  { id: 'bark_brown_02', size: 512 },
  { id: 'clay_plaster', size: 512 },
  // Veranda
  { id: 'dark_wooden_planks', size: 1024, detail: 512 },
  { id: 'plaster_stone_wall_01', size: 1024, detail: 512 },
  { id: 'forest_leaves_02', size: 512 },
];

// 1k is enough: the sky is soft and only shows above the walls.
export const HDRIS = [
  { id: 'dikhololo_sunset' }, // South African savanna at sunset
];

export const LEAVES = [
  { id: 'Leaf001', size: 512 },
  { id: 'Leaf003', size: 512 },
];

const HEADERS = { 'User-Agent': 'treasure-hunt-asset-build' };

async function getJson(url) {
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

async function download(url, path, attempts = 4) {
  if (existsSync(path)) return;
  mkdirSync(dirname(path), { recursive: true });
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: HEADERS });
    if (res.ok) {
      writeFileSync(path, Buffer.from(await res.arrayBuffer()));
      return;
    }
    // The CDN occasionally answers 5xx; wait and retry.
    if (attempt >= attempts || res.status < 500) throw new Error(`${res.status} ${url}`);
    await new Promise((r) => setTimeout(r, 2000 * attempt));
  }
}

// Rebuild outputs only when missing, unless FORCE=1 is set.
const FORCE = process.env.FORCE === '1';
const upToDate = (path) => !FORCE && existsSync(path);

function npx(args) {
  execFileSync('npx', args, { stdio: ['ignore', 'ignore', 'inherit'], cwd: CACHE });
}

const kb = (path) => Math.round(statSync(path).size / 1024) + ' KB';

// Writes a sibling file so relative texture and buffer paths still resolve.
function pickVariant(source, pattern) {
  const gltf = JSON.parse(readFileSync(source, 'utf8'));
  const re = new RegExp(pattern);
  const scene = gltf.scenes[gltf.scene ?? 0];
  scene.nodes = scene.nodes.filter((i) => re.test(gltf.nodes[i].name ?? ''));
  if (!scene.nodes.length) throw new Error(`${source}: no node matches ${pattern}`);
  const center = [0, 2].map((axis) => scene.nodes.reduce((sum, i) => sum + (gltf.nodes[i].translation?.[axis] ?? 0), 0) / scene.nodes.length);
  for (const i of scene.nodes) {
    const t = gltf.nodes[i].translation ?? [0, 0, 0];
    gltf.nodes[i].translation = [t[0] - center[0], t[1], t[2] - center[1]];
  }
  const out = source.replace(/\.gltf$/, '.variant.gltf');
  writeFileSync(out, JSON.stringify(gltf));
  return out;
}

// Transmission renders the scene an extra time per frame, and three.js leaks a render target for it on every PMREM capture.
function stripTransmission(source) {
  const gltf = JSON.parse(readFileSync(source, 'utf8'));
  if (!gltf.extensionsUsed?.includes('KHR_materials_transmission')) return source;
  for (const m of gltf.materials ?? []) delete m.extensions?.KHR_materials_transmission;
  const keep = (list) => list?.filter((e) => e !== 'KHR_materials_transmission');
  gltf.extensionsUsed = keep(gltf.extensionsUsed);
  if (gltf.extensionsRequired) gltf.extensionsRequired = keep(gltf.extensionsRequired);
  const out = source.replace(/\.gltf$/, '.blended.gltf');
  writeFileSync(out, JSON.stringify(gltf));
  return out;
}

async function buildModel({ id, size, simplify, variant }) {
  const out = join(MODELS_OUT, `${id}.glb`);
  if (upToDate(out)) return console.log(`model    ${id.padEnd(24)} ${kb(out)} (cached)`);
  const files = await getJson(`${API}/files/${id}`);
  const gltf = files.gltf['1k'].gltf;
  const dir = join(CACHE, 'models', id);
  const source = join(dir, `${id}.gltf`);
  await download(gltf.url, source);
  for (const [relPath, file] of Object.entries(gltf.include)) {
    await download(file.url, join(dir, relPath));
  }
  const input = stripTransmission(variant ? pickVariant(source, variant) : source);
  npx([
    ...GLTF_TRANSFORM, 'optimize', input, out,
    '--compress', 'meshopt',
    '--texture-compress', 'webp',
    '--texture-size', String(size),
    ...(simplify
      ? ['--simplify-ratio', String(simplify), '--simplify-error', '0.01']
      : ['--simplify-error', '0.0005']),
  ]);
  console.log(`model    ${id.padEnd(24)} ${kb(out)}`);
}

function readGlb(path) {
  const b = readFileSync(path);
  const jsonLength = b.readUInt32LE(12);
  return { json: JSON.parse(b.subarray(20, 20 + jsonLength).toString('utf8')), rest: b.subarray(20 + jsonLength) };
}

function writeGlb(path, json, rest) {
  let text = Buffer.from(JSON.stringify(json));
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const header = Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67, 0); // "glTF"
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(20 + text.length + rest.length, 8);
  header.writeUInt32LE(text.length, 12);
  header.writeUInt32LE(0x4e4f534a, 16); // "JSON"
  writeFileSync(path, Buffer.concat([header, text, rest]));
}

// Column-major 4x4 matrices, as glTF stores them.
const multiply = (a, b) => Array.from({ length: 16 }, (_, i) => {
  const c = Math.floor(i / 4), r = i % 4;
  return a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
});

function nodeMatrix(node) {
  if (node.matrix) return node.matrix;
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = node.scale ?? [1, 1, 1];
  const [tx, ty, tz] = node.translation ?? [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ];
}

// Wraps the scene in a root node that scales it to real size and puts the pivot at its bottom center.
// Uses every vertex: transformed bounding-box corners overshoot on rotated meshes.
function fitToSize(json, bin, { height, length }) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const visit = (index, parent) => {
    const node = json.nodes[index];
    const m = multiply(parent, nodeMatrix(node));
    for (const primitive of json.meshes?.[node.mesh]?.primitives ?? []) {
      const accessor = json.accessors[primitive.attributes.POSITION];
      const view = json.bufferViews[accessor.bufferView];
      const stride = view.byteStride ?? 12;
      const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
      for (let k = 0; k < accessor.count; k++) {
        const o = start + k * stride;
        const p = [bin.readFloatLE(o), bin.readFloatLE(o + 4), bin.readFloatLE(o + 8)];
        for (let a = 0; a < 3; a++) {
          const v = m[a] * p[0] + m[4 + a] * p[1] + m[8 + a] * p[2] + m[12 + a];
          min[a] = Math.min(min[a], v);
          max[a] = Math.max(max[a], v);
        }
      }
    }
    for (const child of node.children ?? []) visit(child, m);
  };
  const scene = json.scenes[json.scene ?? 0];
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  scene.nodes.forEach((i) => visit(i, identity));
  const s = height ? height / (max[1] - min[1]) : length / Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  json.nodes.push({
    name: 'fit',
    scale: [s, s, s],
    translation: [-s * (min[0] + max[0]) / 2, -s * min[1], -s * (min[2] + max[2]) / 2],
    children: scene.nodes,
  });
  scene.nodes = [json.nodes.length - 1];
  return [0, 1, 2].map((a) => +((max[a] - min[a]) * s).toFixed(2));
}

async function buildSketchfab(model) {
  const out = join(MODELS_OUT, `${model.id}.glb`);
  const source = join(CACHE, 'sketchfab', model.file);
  if (!existsSync(source)) throw new Error(`Download ${model.file} from Sketchfab into tools/.cache/sketchfab/`);
  const { json, rest } = readGlb(source);
  const licenseCode = json.asset.extras?.license?.split(' ')[0];
  if (!SKETCHFAB_LICENSES[licenseCode]) throw new Error(`${model.file}: license "${json.asset.extras?.license}" is not allowed`);
  if (upToDate(out)) return console.log(`model    ${model.id.padEnd(24)} ${kb(out)} (cached)`);
  const bin = rest.subarray(8, 8 + rest.readUInt32LE(0)); // skip the BIN chunk header
  const size = fitToSize(json, bin, model);
  // The scan is marked as blended, which breaks depth sorting for no visible gain.
  if (model.opaque) for (const m of json.materials ?? []) delete m.alphaMode;
  // Unlit materials ignore the room lights and have no emissive for the hover glow.
  for (const m of json.materials ?? []) delete m.extensions?.KHR_materials_unlit;
  json.extensionsUsed = json.extensionsUsed?.filter((e) => e !== 'KHR_materials_unlit');
  let fitted = join(CACHE, 'sketchfab', 'fitted', `${model.id}.glb`);
  mkdirSync(dirname(fitted), { recursive: true });
  writeGlb(fitted, json, rest);
  // three.js no longer reads spec/gloss materials; without this the model renders untextured.
  if (json.extensionsUsed?.includes('KHR_materials_pbrSpecularGlossiness')) {
    const converted = fitted.replace(/\.glb$/, '.metalrough.glb');
    npx([...GLTF_TRANSFORM, 'metalrough', fitted, converted]);
    fitted = converted;
  }
  npx([
    ...GLTF_TRANSFORM, 'optimize', fitted, out,
    '--compress', 'meshopt',
    '--texture-compress', 'webp',
    '--texture-size', String(model.size),
    ...(model.simplify
      ? ['--simplify-ratio', String(model.simplify), '--simplify-error', '0.01']
      : ['--simplify-error', '0.0005']),
  ]);
  console.log(`model    ${model.id.padEnd(24)} ${kb(out)} (${size.join(' × ')} m)`);
}

async function buildSurface({ id, size, detail = size }) {
  const files = await getJson(`${API}/files/${id}`);
  const maps = { diff: files.Diffuse, nor_gl: files.nor_gl, arm: files.arm };
  for (const [name, map] of Object.entries(maps)) {
    if (!map) throw new Error(`${id} has no ${name} map`);
    const src = join(CACHE, 'textures', `${id}_${name}_1k.jpg`);
    await download(map['1k'].jpg.url, src);
    const out = join(TEXTURES_OUT, `${id}_${name}.webp`);
    if (upToDate(out)) continue;
    const px = String(name === 'diff' ? size : detail);
    npx([...SHARP, '-i', src, '-o', out, '-f', 'webp', '-q', name === 'nor_gl' ? '90' : '80', 'resize', px, px]);
    console.log(`texture  ${(id + '_' + name).padEnd(34)} ${kb(out)}`);
  }
}

async function buildHdri({ id }) {
  const out = join(HDRI_OUT, `${id}_1k.hdr`);
  if (upToDate(out)) return console.log(`hdri     ${id.padEnd(24)} ${kb(out)} (cached)`);
  const files = await getJson(`${API}/files/${id}`);
  const src = join(CACHE, 'hdri', `${id}_1k.hdr`);
  await download(files.hdri['1k'].hdr.url, src);
  mkdirSync(HDRI_OUT, { recursive: true });
  copyFileSync(src, out);
  console.log(`hdri     ${id.padEnd(24)} ${kb(out)}`);
}

// Joins ambientCG's separate color and opacity JPGs into one RGBA WebP.
async function buildLeaf({ id, size }) {
  const out = join(TEXTURES_OUT, `${id.toLowerCase()}.webp`);
  if (upToDate(out)) return console.log(`leaf     ${id.padEnd(24)} ${kb(out)} (cached)`);
  const zip = join(CACHE, 'ambientcg', `${id}_1K-JPG.zip`);
  await download(`https://ambientcg.com/get?file=${id}_1K-JPG.zip`, zip);
  const dir = join(CACHE, 'ambientcg', id);
  mkdirSync(dir, { recursive: true });
  execFileSync('unzip', ['-o', '-q', zip, '-d', dir]);
  const color = join(dir, `${id}_1K-JPG_Color.jpg`);
  const opacity = join(dir, `${id}_1K-JPG_Opacity.jpg`);
  // sharp resizes before joining channels, so the opacity map must already be at the final size.
  const alphaFull = join(dir, `${id}_alpha_full.png`);
  const alpha = join(dir, `${id}_alpha.png`);
  npx([...SHARP, '-i', opacity, '-o', alphaFull, '-f', 'png', 'extractChannel', 'red']);
  npx([...SHARP, '-i', alphaFull, '-o', alpha, '-f', 'png', 'resize', String(size), String(size)]);
  npx([...SHARP, '-i', color, '-o', out, '-f', 'webp', '-q', '85', 'joinChannel', alpha, '--', 'resize', String(size), String(size)]);
  console.log(`leaf     ${id.padEnd(24)} ${kb(out)}`);
}

async function credits() {
  const rows = [];
  const polyHaven = [
    ...MODELS.map((m) => ({ ...m, kind: 'model' })),
    ...SURFACES.map((s) => ({ ...s, kind: 'texture' })),
    ...HDRIS.map((h) => ({ ...h, kind: 'hdri' })),
  ];
  for (const asset of polyHaven) {
    const info = await getJson(`${API}/info/${asset.id}`);
    rows.push({
      id: asset.id,
      kind: asset.kind,
      name: info.name,
      authors: Object.keys(info.authors || {}),
      source: 'Poly Haven',
      license: 'CC0 1.0',
      licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
      url: `https://polyhaven.com/a/${asset.id}`,
    });
  }
  for (const leaf of LEAVES) {
    const info = (await getJson(`${AMBIENTCG}?id=${leaf.id}`)).foundAssets[0];
    rows.push({
      id: leaf.id,
      kind: 'texture',
      name: info.displayName,
      authors: [],
      source: 'ambientCG',
      license: 'CC0 1.0',
      licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
      url: `https://ambientcg.com/a/${leaf.id}`,
    });
  }
  for (const model of SKETCHFAB) {
    const { json } = readGlb(join(CACHE, 'sketchfab', model.file));
    const extras = json.asset.extras;
    const [, author, authorUrl] = extras.author.match(/^(.*) \((.*)\)$/);
    const converted = ['KHR_materials_pbrSpecularGlossiness', 'KHR_materials_unlit'].some((e) => json.extensionsUsed?.includes(e));
    const changes = `Re-compressed, resized${model.simplify ? ', simplified' : ''}${converted ? ', materials converted to lit metal/roughness' : ''} and re-positioned.`;
    rows.push({
      id: model.id,
      kind: 'model',
      name: extras.title,
      authors: [author],
      authorUrl,
      source: 'Sketchfab',
      ...SKETCHFAB_LICENSES[extras.license.split(' ')[0]],
      url: extras.source,
      changes,
    });
  }
  writeFileSync(join(MODELS_OUT, 'credits.json'), JSON.stringify(rows, null, 2) + '\n');

  const line = (r) => `| [${r.name}](${r.url}) | ${r.authors.join(', ') || r.source} | ${r.source} | ${r.license} |`;
  const table = (kind) => ['| Asset | Author | Source | License |', '|---|---|---|---|', ...rows.filter((r) => r.kind === kind).map(line)].join('\n');
  const attribution = rows.filter((r) => r.license === 'CC BY 4.0').map((r) =>
    `- "${r.name}" (${r.url}) by ${r.authors[0]} (${r.authorUrl}), licensed under CC BY 4.0 (${r.licenseUrl}). Changes: ${r.changes.toLowerCase()}`).join('\n');
  writeFileSync(join(ROOT, 'CREDITS.md'), `# Credits

Most 3D assets come from [Poly Haven](https://polyhaven.com) and
[ambientCG](https://ambientcg.com), released under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (public domain).
Credit is not required for those, but the artists deserve it.

Some models come from [Sketchfab](https://sketchfab.com). Those under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) require attribution,
listed in full below.

The patterned textiles, the trees, the forest, the architecture and the
grass are generated in code for this project.

This file is generated by \`node tools/build-assets.mjs\`.

## Attribution (CC BY 4.0)

${attribution}

## Models

${table('model')}

## Textures

${table('texture')}

## Sky

${table('hdri')}

## Code

- [three.js](https://threejs.org) r180, MIT License, loaded from the jsDelivr CDN.
`);
  console.log(`credits  ${rows.length} assets`);
}

mkdirSync(CACHE, { recursive: true });
mkdirSync(MODELS_OUT, { recursive: true });
mkdirSync(TEXTURES_OUT, { recursive: true });
for (const model of MODELS) await buildModel(model);
for (const model of SKETCHFAB) await buildSketchfab(model);
for (const surface of SURFACES) await buildSurface(surface);
for (const hdri of HDRIS) await buildHdri(hdri);
for (const leaf of LEAVES) await buildLeaf(leaf);
await credits();
