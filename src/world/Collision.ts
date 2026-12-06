// Solid buildings as vertical prisms (footprint polygon from base to top), streamed with the city tiles.
// Answers what the player and the camera need: the floor under a point, pushing a vertical cylinder out of
// walls, and how far a ray gets before it meets a building.

export interface TileColliders {
  meta: Float32Array; // per building: base, top, minX, minZ, maxX, maxZ
  ringIdx: Uint32Array;
  ringOff: Uint32Array;
  pts: Float32Array;
}

interface TileIndex {
  data: TileColliders;
  count: number;
  x0: number;
  z0: number;
  cells: Map<number, number[]>;
}

const CELL = 16;
const cellKey = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);

export interface Push {
  x: number;
  z: number;
  /** a building top the body may stand on, if it is just under the feet (else -Infinity) */
  floor: number;
  hit: boolean;
}

export class Collision {
  private tiles = new Map<string, TileIndex>();
  private seen = new Set<number>();
  /** the terrain / bridge-deck height function of the city */
  constructor(public groundAt: (x: number, z: number) => number) {}

  add(key: string, data: TileColliders | undefined) {
    if (!data) return;
    const count = data.meta.length / 6;
    const cells = new Map<number, number[]>();
    let x0 = Infinity, z0 = Infinity;
    for (let i = 0; i < count; i++) {
      const m = i * 6;
      x0 = Math.min(x0, data.meta[m + 2]); z0 = Math.min(z0, data.meta[m + 3]);
      const cx0 = Math.floor(data.meta[m + 2] / CELL), cz0 = Math.floor(data.meta[m + 3] / CELL);
      const cx1 = Math.floor(data.meta[m + 4] / CELL), cz1 = Math.floor(data.meta[m + 5] / CELL);
      for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) {
        const k = cellKey(cx, cz);
        let list = cells.get(k);
        if (!list) cells.set(k, (list = []));
        list.push(i);
      }
    }
    this.tiles.set(key, { data, count, x0, z0, cells });
  }

  remove(key: string) { this.tiles.delete(key); }
  get tileCount() { return this.tiles.size; }

  /** Calls fn for every building whose bounding box overlaps the rectangle. */
  private each(x0: number, z0: number, x1: number, z1: number, fn: (d: TileColliders, i: number) => boolean | void) {
    const cx0 = Math.floor(x0 / CELL), cz0 = Math.floor(z0 / CELL), cx1 = Math.floor(x1 / CELL), cz1 = Math.floor(z1 / CELL);
    for (const t of this.tiles.values()) {
      const seen = this.seen;
      seen.clear();
      for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) {
        const list = t.cells.get(cellKey(cx, cz));
        if (!list) continue;
        for (const i of list) {
          if (seen.has(i)) continue;
          seen.add(i);
          const m = i * 6, d = t.data.meta;
          if (d[m + 4] < x0 || d[m + 2] > x1 || d[m + 5] < z0 || d[m + 3] > z1) continue;
          if (fn(t.data, i) === true) return;
        }
      }
    }
  }

  /** Even-odd point in polygon over all rings of building i. */
  private inside(d: TileColliders, i: number, x: number, z: number) {
    let c = false;
    for (let r = d.ringIdx[i]; r < d.ringIdx[i + 1]; r++) {
      const a = d.ringOff[r], b = d.ringOff[r + 1], p = d.pts;
      for (let k = a, j = b - 1; k < b; j = k++) {
        const xi = p[2 * k], zi = p[2 * k + 1], xj = p[2 * j], zj = p[2 * j + 1];
        if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
      }
    }
    return c;
  }

  /** Nearest point on the outline of building i: returns [distance, nx, nz] with n pointing outwards from the edge to the point. */
  private nearestEdge(d: TileColliders, i: number, x: number, z: number, out: number[]) {
    let best = Infinity, bx = 0, bz = 0;
    for (let r = d.ringIdx[i]; r < d.ringIdx[i + 1]; r++) {
      const a = d.ringOff[r], b = d.ringOff[r + 1], p = d.pts;
      for (let k = a, j = b - 1; k < b; j = k++) {
        const x1 = p[2 * j], z1 = p[2 * j + 1], x2 = p[2 * k], z2 = p[2 * k + 1];
        const ex = x2 - x1, ez = z2 - z1, l2 = ex * ex + ez * ez || 1e-9;
        const t = Math.max(0, Math.min(1, ((x - x1) * ex + (z - z1) * ez) / l2));
        const px = x1 + ex * t, pz = z1 + ez * t, dx = x - px, dz = z - pz, dd = dx * dx + dz * dz;
        if (dd < best) { best = dd; bx = px; bz = pz; }
      }
    }
    const dist = Math.sqrt(best);
    out[0] = dist; out[1] = dist > 1e-6 ? (x - bx) / dist : 0; out[2] = dist > 1e-6 ? (z - bz) / dist : 0; out[3] = bx; out[4] = bz;
    return out;
  }

  /** Highest surface at (x, z) that is at or below `y + step`: building tops or the ground. */
  floorAt(x: number, z: number, y = Infinity, step = 0.5) {
    let floor = this.groundAt(x, z);
    this.each(x, z, x, z, (d, i) => {
      const top = d.meta[i * 6 + 1];
      if (top <= y + step && top > floor && this.inside(d, i, x, z)) floor = top;
    });
    return floor;
  }

  /** Top of the building at (x, z), or -Infinity. */
  roofAt(x: number, z: number) {
    let roof = -Infinity;
    this.each(x, z, x, z, (d, i) => { const top = d.meta[i * 6 + 1]; if (top > roof && this.inside(d, i, x, z)) roof = top; });
    return roof;
  }

  private tmp = [0, 0, 0, 0, 0];
  /**
   * Pushes a vertical cylinder (centre x, z; feet at y; height h; radius r) out of building walls.
   * Building tops within `step` above the feet are reported as a floor instead of a wall.
   */
  pushOut(x: number, y: number, z: number, r: number, h: number, step: number, out: Push): Push {
    out.x = x; out.z = z; out.floor = -Infinity; out.hit = false;
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      this.each(out.x - r, out.z - r, out.x + r, out.z + r, (d, i) => {
        const m = i * 6, base = d.meta[m], top = d.meta[m + 1];
        if (y + h <= base || y >= top) return;                       // above the roof or below the base
        const inside = this.inside(d, i, out.x, out.z);
        if (top - y <= step) {                                       // a ledge to step onto
          if (inside || this.nearestEdge(d, i, out.x, out.z, this.tmp)[0] < r * 0.5) out.floor = Math.max(out.floor, top);
          return;
        }
        const e = this.nearestEdge(d, i, out.x, out.z, this.tmp);
        if (inside) { out.x = e[3] - e[1] * (r + 0.01); out.z = e[4] - e[2] * (r + 0.01); moved = out.hit = true; }
        else if (e[0] < r) { out.x += e[1] * (r - e[0] + 0.001); out.z += e[2] * (r - e[0] + 0.001); moved = out.hit = true; }
      });
      if (!moved) break;
    }
    return out;
  }

  /** Is the point inside any building? */
  solidAt(x: number, y: number, z: number) {
    let hit = false;
    this.each(x, z, x, z, (d, i) => {
      const m = i * 6;
      if (y > d.meta[m] && y < d.meta[m + 1] && this.inside(d, i, x, z)) { hit = true; return true; }
    });
    return hit || y < this.groundAt(x, z);
  }

  /**
   * How far along the ray from (ox, oy, oz) in unit direction (dx, dy, dz) the first building or the ground is,
   * up to maxDist. Marched in small steps and refined: cheap and robust for a camera boom of a few metres.
   */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number, margin = 0.3) {
    const step = 0.35;
    let last = 0;
    const blocked = (t: number) => {
      const x = ox + dx * t, y = oy + dy * t, z = oz + dz * t;
      if (y < this.groundAt(x, z) + margin) return true;
      let hit = false;
      this.each(x - margin, z - margin, x + margin, z + margin, (d, i) => {
        const m = i * 6;
        if (y < d.meta[m] - margin || y > d.meta[m + 1] + margin) return;
        if (this.inside(d, i, x, z) || this.nearestEdge(d, i, x, z, this.tmp)[0] < margin) { hit = true; return true; }
      });
      return hit;
    };
    for (let t = step; t <= maxDist + 1e-6; t += step) {
      if (blocked(t)) {
        let lo = last, hi = t;
        for (let k = 0; k < 6; k++) { const mid = (lo + hi) / 2; if (blocked(mid)) hi = mid; else lo = mid; }
        return lo;
      }
      last = t;
    }
    return maxDist;
  }

  /** Buildings near a point, for choosing a rooftop: [cx, cz, top, area] of each. */
  buildingsNear(x: number, z: number, radius: number) {
    const found: { cx: number; cz: number; top: number; base: number; w: number; d: number; inside: (x: number, z: number) => boolean }[] = [];
    this.each(x - radius, z - radius, x + radius, z + radius, (d, i) => {
      const m = i * 6, meta = d.meta;
      found.push({ cx: (meta[m + 2] + meta[m + 4]) / 2, cz: (meta[m + 3] + meta[m + 5]) / 2, top: meta[m + 1], base: meta[m], w: meta[m + 4] - meta[m + 2], d: meta[m + 5] - meta[m + 3], inside: (px, pz) => this.inside(d, i, px, pz) });
    });
    return found;
  }
}
