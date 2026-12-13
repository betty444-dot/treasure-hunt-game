// Downloads the room's CC0 assets from Poly Haven and compresses them for the web.
//
//   node tools/build-assets.mjs
//
// Output (commit these):
//   public/models/<id>.glb          meshopt geometry + WebP textures
//   public/textures/<id>_<map>.webp room surface textures (color, normal, AO/roughness/metal)
//   public/models/credits.json      authors and links, shown in CREDITS.md
//
// Needs Node 18+ and network access. The compression tools run through npx,
// so they are not app dependencies and are not installed on Vercel.
// Downloads are cached in tools/.cache (git-ignored), so reruns are fast.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, 'tools', '.cache');
const MODELS_OUT = join(ROOT, 'public', 'models');
const TEXTURES_OUT = join(ROOT, 'public', 'textures');
const API = 'https://api.polyhaven.com';
const GLTF_TRANSFORM = ['--yes', '@gltf-transform/cli@4.2.1'];
const SHARP = ['--yes', 'sharp-cli@5.1.0'];

// Models. `size` caps texture resolution: small hidden items do not need
// more than 256px because they never cover much of the screen.
export const MODELS = [
  // furniture and decor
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
  { id: 'wooden_lantern_01', size: 512 },
  // hidden items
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
];

// Room surfaces: color (diff), normal (nor_gl), and arm (R=AO, G=roughness, B=metalness).
export const SURFACES = [
  { id: 'patterned_clay_plaster', size: 1024 },
  { id: 'clay_floor_001', size: 1024 },
  { id: 'thatch_roof_angled', size: 1024 },
  { id: 'rough_wood', size: 512 },
  { id: 'wood_shutter', size: 512 },
  { id: 'tatami_mat', size: 512 },
];

async function getJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'treasure-hunt-asset-build' } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

async function download(url, path, attempts = 4) {
  if (existsSync(path)) return;
  mkdirSync(dirname(path), { recursive: true });
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': 'treasure-hunt-asset-build' } });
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

async function buildModel({ id, size }) {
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
  npx([
    ...GLTF_TRANSFORM, 'optimize', source, out,
    '--compress', 'meshopt',
    '--texture-compress', 'webp',
    '--texture-size', String(size),
    '--simplify-error', '0.0005',
  ]);
  console.log(`model    ${id.padEnd(24)} ${kb(out)}`);
}

async function buildSurface({ id, size }) {
  const files = await getJson(`${API}/files/${id}`);
  const maps = { diff: files.Diffuse, nor_gl: files.nor_gl, arm: files.arm };
  for (const [name, map] of Object.entries(maps)) {
    if (!map) throw new Error(`${id} has no ${name} map`);
    const src = join(CACHE, 'textures', `${id}_${name}_1k.jpg`);
    await download(map['1k'].jpg.url, src);
    const out = join(TEXTURES_OUT, `${id}_${name}.webp`);
    if (upToDate(out)) continue;
    npx([...SHARP, '-i', src, '-o', out, '-f', 'webp', '-q', name === 'nor_gl' ? '90' : '80', 'resize', String(size), String(size)]);
    console.log(`texture  ${(id + '_' + name).padEnd(34)} ${kb(out)}`);
  }
}

async function credits() {
  const all = [...MODELS.map((m) => ({ ...m, kind: 'model' })), ...SURFACES.map((s) => ({ ...s, kind: 'texture' }))];
  const rows = [];
  for (const asset of all) {
    const info = await getJson(`${API}/info/${asset.id}`);
    rows.push({
      id: asset.id,
      kind: asset.kind,
      name: info.name,
      authors: Object.keys(info.authors || {}),
      license: 'CC0 1.0',
      url: `https://polyhaven.com/a/${asset.id}`,
    });
  }
  writeFileSync(join(MODELS_OUT, 'credits.json'), JSON.stringify(rows, null, 2) + '\n');

  const line = (r) => `| [${r.name}](${r.url}) | ${r.authors.join(', ') || 'Poly Haven'} | ${r.license} |`;
  const table = (kind) => ['| Asset | Author | License |', '|---|---|---|', ...rows.filter((r) => r.kind === kind).map(line)].join('\n');
  writeFileSync(join(ROOT, 'CREDITS.md'), `# Credits

The 3D room uses free assets from [Poly Haven](https://polyhaven.com), all
released under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
(public domain). Credit is not required, but the artists deserve it.

This file is generated by \`node tools/build-assets.mjs\`.

## Models

${table('model')}

## Textures

${table('texture')}

## Code

- [three.js](https://threejs.org) r180, MIT License, loaded from the jsDelivr CDN.
`);
  console.log(`credits  ${rows.length} assets`);
}

mkdirSync(CACHE, { recursive: true });
mkdirSync(MODELS_OUT, { recursive: true });
mkdirSync(TEXTURES_OUT, { recursive: true });
for (const model of MODELS) await buildModel(model);
for (const surface of SURFACES) await buildSurface(surface);
await credits();
