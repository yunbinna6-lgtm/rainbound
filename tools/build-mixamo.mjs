// Builds public/models/hero-mixamo.glb from a Mixamo character and Mixamo animations (FBX), for RAINBOUND.
//
//   node tools/build-mixamo.mjs <folder with the .fbx files> [character file name]
//
// 1. converts every FBX to glTF with FBX2glTF (npm: fbx2gltf);
// 2. keeps the character's mesh, skeleton and materials, textures down to 2048 px WebP;
// 3. copies each animation onto the character's skeleton (same Mixamo rig), named by RAINBOUND's clip names;
// 4. takes the forward drift out of the walk and run cycles (the game moves the body itself), keeping the bob;
// 5. writes one GLB.
//
// The FBX sources are not kept in the repository (Mixamo's terms: use in a project, not redistribution as files).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, textureCompress } from '@gltf-transform/functions';
import sharp from 'sharp';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const ANIMS_ONLY = process.argv.includes('--anims-only');
const SRC = args[0];
const CHAR = args[1] || 'Ch20_nonPBR.fbx';
// --anims-only: just the skeleton and the clips (to drive another character by retargeting)
const OUT = ANIMS_ONLY ? 'public/models/anim-mixamo.glb' : 'public/models/hero-mixamo.glb';
if (!SRC) { console.error('usage: node tools/build-mixamo.mjs <folder of .fbx> [character.fbx]'); process.exit(1); }

// file name (without a leading hash and the extension) -> clip name in the game; loop: strip the forward drift
const CLIPS = {
  Idle: { name: 'idle' }, Breathing_Idle: { name: 'idle_breathe' },
  Walking: { name: 'walk', loop: true }, Standard_Run: { name: 'run', loop: true }, Running: { name: 'sprint', loop: true },
  Jumping_Up: { name: 'jump' }, Falling_Idle: { name: 'fall' }, Falling_To_Landing: { name: 'land' },
  Floating: { name: 'float' }, Treading_Water: { name: 'tread' },
  Stand_To_Sit: { name: 'sit_down' }, Sitting: { name: 'sitting' }, Sit_To_Stand: { name: 'stand_up' },
  Laying_Idle: { name: 'lie' },
};

const require = createRequire(import.meta.url);
let bin;
try { bin = path.join(path.dirname(require.resolve('fbx2gltf/package.json')), 'bin', os.type(), os.type() === 'Windows_NT' ? 'FBX2glTF.exe' : 'FBX2glTF'); }
catch { console.error('FBX2glTF is needed: npm i --no-save fbx2gltf'); process.exit(1); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-mixamo-'));
const convert = (file) => {
  const out = path.join(tmp, path.basename(file, '.fbx'));
  execFileSync(bin, ['--binary', '--input', file, '--output', out], { stdio: 'ignore' });
  return out + '.glb';
};

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
console.log('character:', CHAR);
const doc = await io.read(convert(path.join(SRC, CHAR)));
const root = doc.getRoot();
for (const a of root.listAnimations()) a.dispose(); // (the bind pose "take")
const byName = new Map(root.listNodes().map((n) => [n.getName(), n]));
const buffer = root.listBuffers()[0];

for (const file of fs.readdirSync(SRC).filter((f) => f.endsWith('.fbx') && f !== CHAR)) {
  const key = path.basename(file, '.fbx').replace(/^[0-9a-f]{6,}-/, '');
  const spec = CLIPS[key];
  if (!spec) { console.log('  (skipped, unknown clip)', file); continue; }
  const src = await io.read(convert(path.join(SRC, file)));
  const a = src.getRoot().listAnimations()[0];
  if (!a) continue;
  const clip = doc.createAnimation(spec.name);
  let channels = 0;
  for (const ch of a.listChannels()) {
    const target = byName.get(ch.getTargetNode().getName());
    const p = ch.getTargetPath();
    if (!target || p === 'scale' || p === 'weights') continue;
    // only the hips move: the other bones keep the character's own proportions
    if (p === 'translation' && !/Hips$/.test(target.getName())) continue;
    const s = ch.getSampler(), input = s.getInput().getArray().slice(), out = s.getOutput().getArray().slice();
    if (p === 'translation' && spec.loop) {
      // the cycle walks forward: take the straight line from its first to its last position out of it
      const n = out.length / 3, t0 = input[0], t1 = input[input.length - 1];
      const sx = out[0], sz = out[2], ex = out[(n - 1) * 3], ez = out[(n - 1) * 3 + 2];
      for (let i = 0; i < n; i++) { const k = (input[i] - t0) / (t1 - t0 || 1); out[i * 3] -= sx + (ex - sx) * k; out[i * 3 + 2] -= sz + (ez - sz) * k; }
      spec.speed = Math.hypot(ex - sx, ez - sz) / (t1 - t0 || 1);
    }
    const sampler = doc.createAnimationSampler()
      .setInput(doc.createAccessor().setType('SCALAR').setArray(input).setBuffer(buffer))
      .setOutput(doc.createAccessor().setType(s.getOutput().getType()).setArray(out).setBuffer(buffer))
      .setInterpolation(s.getInterpolation());
    clip.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(target).setTargetPath(p).setSampler(sampler));
    channels++;
  }
  console.log(`  ${spec.name.padEnd(13)} ${channels} channels${spec.speed ? `, natural speed ${spec.speed.toFixed(2)} m/s` : ''}`);
  clip.setExtras({ speed: spec.speed ?? 0 });
}

for (const m of root.listMaterials()) { m.setDoubleSided(false); }
if (ANIMS_ONLY) {
  for (const n of root.listNodes()) { n.setMesh(null); n.setSkin(null); }
  for (const m of root.listMeshes()) m.dispose();
  for (const s of root.listSkins()) s.dispose();
  for (const t of root.listTextures()) t.dispose();
  for (const m of root.listMaterials()) m.dispose();
}
await doc.transform(
  prune({ keepLeaves: true }), dedup(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [2048, 2048], quality: 86 }),
);
root.getAsset().generator = 'RAINBOUND tools/build-mixamo.mjs';
fs.mkdirSync(path.dirname(OUT), { recursive: true });
await io.write(OUT, doc);
console.log(`wrote ${OUT}: ${(fs.statSync(OUT).size / 1e6).toFixed(2)} MB, ${root.listAnimations().length} clips`);
fs.rmSync(tmp, { recursive: true, force: true });
