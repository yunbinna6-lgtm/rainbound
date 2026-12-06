// Builds public/models/hero.glb: the player character, from the CC0 MakeHuman-derived GLBs of
// kblood/CharacterCreator (output/ folder, CC0-1.0, see LICENSES.md).
//
//   node tools/build-character.mjs <path to CharacterCreator/output> [config.json]
//
// What it does:
//   1. bakes the body shape (morph targets) into the vertices of the body, the clothes and the hair, and moves
//      the skeleton's joints the way the same morphs move them (base_body.joints.json);
//   2. drops the skin under the clothes and the cloth under outer layers (the _CCZONE masks), so that nothing
//      pokes through;
//   3. puts every garment on the body's one skeleton;
//   4. keeps the locomotion clips (fitted to the new joint positions);
//   5. writes one compact GLB with no morph targets.
//
// The character is data: another outfit, hair or body is a change to CONFIG (or a config file), nothing more.
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { mergeDocuments, prune, dedup, textureCompress } from '@gltf-transform/functions';
import sharp from 'sharp';

const SRC = process.argv[2];
if (!SRC) { console.error('usage: node tools/build-character.mjs <CharacterCreator/output> [config.json]'); process.exit(1); }

// ---------------------------------------------------------------- the character
const CONFIG = {
  // morph weights (0..1); correctives are worked out below from the macro values
  shape: {
    gender_male: 1, muscle_max: 0.3, weight_min: 0.2, height_tall: 0, proportions_ideal: 0.55,
    face_jaw_width_incr: 0.15, face_cheekbones_incr: 0.1, face_eye_size_decr: 0.15, face_nose_width_decr: 0.1,
  },
  // garments in CharacterCreator's catalog (clothing.json): id -> colour (sRGB hex)
  outfit: { jeans: '#2c3a52', hoodie: '#3a3f47', shoes: '#e8e6e1' },
  hair: { id: 'short02', color: '#1b1612' },
  skin: '#d8a687', eyebrow: '#1b1612', iris: '#2a1a10',
  clips: ['idle', 'idle_breathe', 'walk', 'run', 'jump', 'fall', 'land'],
  drop: ['Teeth', 'Tongue'],
  out: 'public/models/hero.glb',
};
if (process.argv[3]) Object.assign(CONFIG, JSON.parse(fs.readFileSync(process.argv[3], 'utf8')));

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const read = (f) => io.read(path.join(SRC, f));
const catalog = JSON.parse(fs.readFileSync(path.join(SRC, 'clothing.json'), 'utf8'));
const hairCatalog = JSON.parse(fs.readFileSync(path.join(SRC, 'hair.json'), 'utf8'));
const joints = JSON.parse(fs.readFileSync(path.join(SRC, 'base_body.joints.json'), 'utf8'));

// macro weights + the corrective blends MakeHuman pairs with them (product of the two macro weights)
const weights = { ...CONFIG.shape };
for (const name of Object.keys(joints.morphs)) {
  const m = /^corr_(.+)__(.+)$/.exec(name);
  if (m) weights[name] = (weights[m[1]] ?? 0) * (weights[m[2]] ?? 0);
}

const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const hexLinear = (hex) => [1, 3, 5].map((i) => srgbToLinear(parseInt(hex.slice(i, i + 2), 16) / 255));

// ---------------------------------------------------------------- documents
const doc = await read('base_body.glb');
const anim = await read('base_body_anim.glb');
const parts = [];
for (const [id, color] of Object.entries(CONFIG.outfit)) {
  const item = catalog.items.find((i) => i.id === id);
  if (!item) throw new Error(`no garment ${id}`);
  parts.push({ file: item.file, mesh: item.mesh, color, layer: item.layer, hides: item.hidesBodyZones.reduce((b, z) => b | catalog.bodyZones[z], 0) });
}
const hairItem = hairCatalog.styles.find((s) => s.id === CONFIG.hair.id);
parts.push({ file: hairItem.file, mesh: hairItem.mesh, color: CONFIG.hair.color, layer: 9, hides: 0 });

const root = doc.getRoot();
const bodySkin = root.listSkins()[0];
const jointIndex = new Map(bodySkin.listJoints().map((j, i) => [j.getName(), i]));

// merge every garment into the body's document, then move its mesh onto the body's skeleton
for (const p of parts) {
  const before = new Set(root.listNodes());
  mergeDocuments(doc, await read(p.file));
  const fresh = root.listNodes().filter((n) => !before.has(n));
  const node = fresh.find((n) => n.getMesh()?.getName() === p.mesh);
  if (!node) throw new Error(`mesh ${p.mesh} not found in ${p.file}`);
  const skin = node.getSkin(), names = skin.listJoints().map((j) => j.getName());
  for (const prim of node.getMesh().listPrimitives()) {
    const J = prim.getAttribute('JOINTS_0'), a = J.getArray().slice();
    for (let i = 0; i < a.length; i++) a[i] = jointIndex.get(names[a[i]]);
    J.setArray(a);
  }
  node.setSkin(bodySkin);
  p.node = node;
  // the garment's own scene and skeleton are no longer used
  const bodyScene = root.listScenes()[0];
  for (const s of root.listScenes()) if (s !== bodyScene) { for (const c of s.listChildren()) { if (c !== node) c.dispose(); } s.dispose(); }
  bodyScene.addChild(node);
  skin.dispose();
}

// ---------------------------------------------------------------- shape: bake the morph targets
function bake(mesh) {
  const names = mesh.getExtras()?.targetNames ?? [];
  for (const prim of mesh.listPrimitives()) {
    const targets = prim.listTargets();
    for (const sem of ['POSITION', 'NORMAL']) {
      const base = prim.getAttribute(sem);
      if (!base) continue;
      const out = base.getArray().slice();
      targets.forEach((t, k) => {
        const w = weights[names[k]] ?? 0, d = t.getAttribute(sem);
        if (!w || !d) return;
        // (targets are stored as normalized integers: getElement decodes them)
        const n = d.getCount(), e = [0, 0, 0];
        for (let i = 0; i < n; i++) { d.getElement(i, e); out[3 * i] += w * e[0]; out[3 * i + 1] += w * e[1]; out[3 * i + 2] += w * e[2]; }
      });
      if (sem === 'NORMAL') for (let i = 0; i < out.length; i += 3) { const l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1; out[i] /= l; out[i + 1] /= l; out[i + 2] /= l; }
      base.setArray(out);
    }
    for (const t of targets) { prim.removeTarget(t); t.dispose(); }
  }
  mesh.setWeights([]);
  const extras = { ...mesh.getExtras() };
  delete extras.targetNames;
  mesh.setExtras(extras);
}
for (const mesh of root.listMeshes()) bake(mesh);

// ---------------------------------------------------------------- skeleton: move the joints with the morphs
// rest world matrices of the joints (column-major 4x4 as plain arrays)
const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
function compose(t, q, s) {
  const [x, y, z, w] = q, x2 = x + x, y2 = y + y, z2 = z + z, xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
  return [(1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0, (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0, (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0, t[0], t[1], t[2], 1];
}
function invert(m) { // affine inverse (rotation * uniform-ish scale + translation)
  const [a00, a01, a02, , a10, a11, a12, , a20, a21, a22, , tx, ty, tz] = m;
  const b01 = a22 * a11 - a12 * a21, b11 = -a22 * a10 + a12 * a20, b21 = a21 * a10 - a11 * a20;
  const det = a00 * b01 + a01 * b11 + a02 * b21, id = 1 / det;
  const r = [b01 * id, (-a22 * a01 + a02 * a21) * id, (a12 * a01 - a02 * a11) * id, 0, b11 * id, (a22 * a00 - a02 * a20) * id, (-a12 * a00 + a02 * a10) * id, 0, b21 * id, (-a21 * a00 + a01 * a20) * id, (a11 * a00 - a01 * a10) * id, 0, 0, 0, 0, 1];
  r[12] = -(r[0] * tx + r[4] * ty + r[8] * tz); r[13] = -(r[1] * tx + r[5] * ty + r[9] * tz); r[14] = -(r[2] * tx + r[6] * ty + r[10] * tz);
  return r;
}
const local = (n) => compose(n.getTranslation(), n.getRotation(), n.getScale());
const parentOf = new Map();
for (const n of root.listNodes()) for (const c of n.listChildren()) parentOf.set(c, n);
const world = (n) => (parentOf.get(n) ? mul(world(parentOf.get(n)), local(n)) : local(n));

const jointNodes = bodySkin.listJoints();
const oldLocalT = new Map(jointNodes.map((j) => [j.getName(), j.getTranslation().slice()]));
const targetWorld = new Map();
for (const j of jointNodes) {
  const w = world(j), name = j.getName();
  const p = [w[12], w[13], w[14]];
  for (const [morph, deltas] of Object.entries(joints.morphs)) {
    const wt = weights[morph]; if (!wt || !deltas[name]) continue;
    for (let k = 0; k < 3; k++) p[k] += wt * deltas[name][k];
  }
  w[12] = p[0]; w[13] = p[1]; w[14] = p[2];
  targetWorld.set(j, w);
}
// parents first: each joint's local translation from the new world matrices
const depth = (n) => (parentOf.get(n) ? 1 + depth(parentOf.get(n)) : 0);
for (const j of [...jointNodes].sort((a, b) => depth(a) - depth(b))) {
  const parent = parentOf.get(j);
  const pw = parent ? (targetWorld.get(parent) ?? world(parent)) : null;
  const l = pw ? mul(invert(pw), targetWorld.get(j)) : targetWorld.get(j);
  j.setTranslation([l[12], l[13], l[14]]);
}
// inverse bind matrices from the new rest pose
{
  const ibm = bodySkin.getInverseBindMatrices(), arr = ibm.getArray().slice();
  jointNodes.forEach((j, i) => arr.set(invert(world(j)), i * 16));
  ibm.setArray(arr);
}

// ---------------------------------------------------------------- hidden surfaces
const ZONE = '_CCZONE';
const layered = [{ node: root.listNodes().find((n) => n.getMesh()?.getName() === 'base'), layer: -1 }, ...parts.map((p) => ({ node: p.node, layer: p.layer }))];
let dropped = 0;
for (const { node, layer } of layered) {
  const hide = parts.filter((p) => p.layer > layer).reduce((b, p) => b | p.hides, 0);
  for (const prim of node.getMesh().listPrimitives()) {
    const zone = prim.getAttribute(ZONE);
    if (zone && hide) {
      const z = zone.getArray(), idx = prim.getIndices(), a = idx.getArray(), keep = [];
      for (let i = 0; i < a.length; i += 3) {
        const covered = (z[a[i]] & hide) && (z[a[i + 1]] & hide) && (z[a[i + 2]] & hide);
        if (covered) dropped++; else keep.push(a[i], a[i + 1], a[i + 2]);
      }
      idx.setArray(new a.constructor(keep));
    }
    for (const sem of prim.listSemantics()) if (sem.startsWith('_')) { const at = prim.getAttribute(sem); prim.setAttribute(sem, null); at.dispose(); }
  }
}
console.log(`hidden triangles dropped: ${dropped}`);

// ---------------------------------------------------------------- materials
const setColor = (matName, hex) => { const m = root.listMaterials().find((x) => x.getName() === matName); if (!m) return; const gain = m.getExtras()?.tint?.gain ?? 1; const c = hexLinear(hex).map((v) => Math.min(1, v * gain)); m.setBaseColorFactor([...c, 1]); };
for (const p of parts) setColor(p.node.getMesh().listPrimitives()[0].getMaterial().getName(), p.color);
setColor('Skin', CONFIG.skin); setColor('Eyebrow', CONFIG.eyebrow); setColor('Iris', CONFIG.iris);
for (const m of root.listMaterials()) {
  const e = { ...m.getExtras() }; delete e.tint; delete e.ccMask; delete e.ccRegions; m.setExtras(e);
}
// textures used only as masks for the editor's tints are not needed
for (const t of root.listTextures()) if (/ccMask|ccRegions/.test(t.getName())) t.dispose();

// drop meshes not wanted (teeth, tongue: never seen from the third-person camera)
for (const n of root.listNodes()) if (CONFIG.drop.includes(n.getMesh()?.getName())) { n.getMesh().dispose(); n.dispose(); }

// ---------------------------------------------------------------- animation clips
// copied from the animated body by joint name; translation keys are shifted by how much each joint moved
{
  const byName = new Map(jointNodes.map((j) => [j.getName(), j]));
  for (const a of anim.getRoot().listAnimations()) {
    if (!CONFIG.clips.includes(a.getName())) continue;
    const clip = doc.createAnimation(a.getName());
    for (const ch of a.listChannels()) {
      const target = byName.get(ch.getTargetNode().getName());
      if (!target) continue;
      const s = ch.getSampler(), path = ch.getTargetPath();
      const input = doc.createAccessor().setType('SCALAR').setArray(s.getInput().getArray().slice());
      let out = s.getOutput().getArray().slice();
      if (path === 'translation') {
        const o = oldLocalT.get(target.getName()), n = target.getTranslation();
        for (let i = 0; i < out.length; i += 3) for (let k = 0; k < 3; k++) out[i + k] += n[k] - o[k];
      }
      if (path === 'scale' || path === 'weights') continue;
      const output = doc.createAccessor().setType(s.getOutput().getType()).setArray(out);
      const sampler = doc.createAnimationSampler().setInput(input).setOutput(output).setInterpolation(s.getInterpolation());
      clip.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(target).setTargetPath(path).setSampler(sampler));
    }
  }
}
// nodes no longer reachable from the scene (the garments' own skeletons) are dropped
{
  const reach = new Set();
  const walk = (n) => { reach.add(n); n.listChildren().forEach(walk); };
  root.listScenes().forEach((s) => s.listChildren().forEach(walk));
  for (const n of root.listNodes()) if (!reach.has(n)) n.dispose();
}
// report the height of the body in its rest pose (top of the hair or head)
{
  let top = -Infinity, bottom = Infinity;
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) {
    const a = p.getAttribute('POSITION').getArray();
    for (let i = 1; i < a.length; i += 3) { top = Math.max(top, a[i]); bottom = Math.min(bottom, a[i]); }
  }
  console.log(`rest-pose extent (mesh space, before the armature's rotation): ${bottom.toFixed(3)} .. ${top.toFixed(3)}`);
}
const buffer = root.listBuffers()[0];
for (const acc of root.listAccessors()) acc.setBuffer(buffer);
for (const b of root.listBuffers()) if (b !== buffer) b.dispose();

await doc.transform(
  prune({ keepAttributes: false, keepLeaves: false }),
  dedup(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024], quality: 88 }),
);
root.getAsset().generator = 'RAINBOUND tools/build-character.mjs (CC0 sources: MakeHuman via kblood/CharacterCreator)';
fs.mkdirSync(path.dirname(CONFIG.out), { recursive: true });
await io.write(CONFIG.out, doc);
const size = fs.statSync(CONFIG.out).size;
console.log(`wrote ${CONFIG.out}: ${(size / 1e6).toFixed(2)} MB, ${root.listMeshes().length} meshes, ${root.listAnimations().length} clips`);
