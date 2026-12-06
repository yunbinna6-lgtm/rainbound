import { Collision, type TileColliders } from '../src/world/Collision';

/** A flat ground at y = 0 with axis-aligned box buildings: [minX, minZ, maxX, maxZ, top]. */
export function boxWorld(boxes: [number, number, number, number, number][]) {
  const meta = new Float32Array(boxes.length * 6), ringIdx = new Uint32Array(boxes.length + 1), ringOff = [0], pts: number[] = [];
  boxes.forEach(([x0, z0, x1, z1, top], i) => {
    pts.push(x0, z0, x1, z0, x1, z1, x0, z1);
    ringOff.push(pts.length / 2);
    ringIdx[i + 1] = ringOff.length - 1;
    meta.set([0, top, x0, z0, x1, z1], i * 6);
  });
  const c = new Collision(() => 0);
  c.add('0_0', { meta, ringIdx, ringOff: new Uint32Array(ringOff), pts: new Float32Array(pts) } as TileColliders);
  return c;
}
export const BOUNDS = { minX: -2000, maxX: 2000, minZ: -2000, maxZ: 2000 };
