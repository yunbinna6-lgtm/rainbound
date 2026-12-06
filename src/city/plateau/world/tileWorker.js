// Fetches, decodes and meshes tiles off the main thread.
import { decodeTile } from '../shared/tileformat.js';
import { buildTile } from './meshing.js';
import { makeSurface } from '../shared/decks.js';

let grid = null, surface = null, marks = [];

// All typed arrays in a result, so they are transferred rather than copied.
function buffers(o, out = []) {
  for (const v of Object.values(o)) {
    if (ArrayBuffer.isView(v)) out.push(v.buffer);
    else if (v && typeof v === 'object') buffers(v, out);
  }
  return out;
}

// Static mesh of a tile (PLATEAU models; format: encodeMesh in tools/pipeline/meshes.mjs) -> flat-shaded arrays.
async function models(url) {
  const res = await fetch(url);
  if (!res.ok) return null;
  const buf = await res.arrayBuffer(), n = new DataView(buf).getUint32(0, true);
  const position = new Float32Array(buf.slice(4, 4 + n * 12)), rgb = new Uint8Array(buf, 4 + n * 12, n * 3);
  const normal = new Float32Array(n * 3), color = new Float32Array(n * 3);
  const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  for (let i = 0; i < n * 3; i++) color[i] = lin(rgb[i] / 255);
  for (let i = 0; i < n * 3; i += 9) {
    const ux = position[i + 3] - position[i], uy = position[i + 4] - position[i + 1], uz = position[i + 5] - position[i + 2];
    const vx = position[i + 6] - position[i], vy = position[i + 7] - position[i + 1], vz = position[i + 8] - position[i + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    for (let k = 0; k < 9; k += 3) { normal[i + k] = nx; normal[i + k + 1] = ny; normal[i + k + 2] = nz; }
  }
  return { position, normal, color };
}

// RAINBOUND: the buildings as solid prisms (footprint rings, base, top) for collision on the main thread.
//   meta  per building: base, top, minX, minZ, maxX, maxZ
//   rings per building: [ringIdx[i], ringIdx[i + 1]) into ringOff; a ring's points: pts[2 * ringOff[r] .. 2 * ringOff[r + 1])
// extras: the roofs' small solids from the mesher (y0, y1, four corners: 10 floats each)
function colliders(buildings, extras = new Float32Array(0)) {
  const solid = buildings.filter((b) => b.height > 2.5 && !(b.flags & 2)); // (BFLAG.NO_SOLID: open structures)
  const nExtra = extras.length / 10, total = solid.length + nExtra;
  const meta = new Float32Array(total * 6), ringIdx = new Uint32Array(total + 1), ringOff = [0], pts = [];
  solid.forEach((b, i) => {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const rings of b.polygons) for (const ring of rings) {
      for (let k = 0; k < ring.length; k += 2) { const x = ring[k], z = ring[k + 1]; pts.push(x, z); if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
      ringOff.push(pts.length / 2);
    }
    ringIdx[i + 1] = ringOff.length - 1;
    meta.set([b.base, b.base + b.height, x0, z0, x1, z1], i * 6);
  });
  for (let k = 0; k < nExtra; k++) {
    const o = k * 10, i = solid.length + k;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let c = 0; c < 4; c++) { const x = extras[o + 2 + c * 2], z = extras[o + 3 + c * 2]; pts.push(x, z); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    ringOff.push(pts.length / 2);
    ringIdx[i + 1] = ringOff.length - 1;
    meta.set([extras[o], extras[o + 1], x0, z0, x1, z1], i * 6);
  }
  return { meta, ringIdx, ringOff: new Uint32Array(ringOff), pts: new Float32Array(pts) };
}

self.onmessage = async ({ data: m }) => {
  if (m.type === 'init') {
    grid = { ...m.grid, data: new Float32Array(m.grid.data) };
    surface = makeSurface(grid, m.decks);
    marks = m.marks ?? [];
    return;
  }
  if (m.type === 'tile') {
    try {
      const res = await fetch(m.url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const tile = decodeTile(await res.arrayBuffer());
      const mesh = buildTile(tile, grid, m.tileSize, surface, marks);
      mesh.colliders = colliders(tile.buildings, mesh.buildings.solids); // (RAINBOUND: building footprints and roof props for the game's collision)
      if (m.meshUrl) mesh.models = await models(m.meshUrl);
      self.postMessage({ type: 'tile', key: m.key, mesh }, buffers(mesh));
    } catch (e) {
      self.postMessage({ type: 'error', key: m.key, message: e.message });
    }
  }
};
