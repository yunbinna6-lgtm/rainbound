// Where the game begins: a rooftop east of Shinjuku Station, looking west over the tracks to the towers.
import type { Collision } from '../world/Collision';

/** Near Shinjuku-sanchome (metres from the area's origin at the station; x east, z south). */
export const SPAWN = { x: 380, z: -60, lookX: -800, lookZ: 40, minHeight: 22, maxHeight: 75 };

export function findRooftop(collision: Collision, s = SPAWN) {
  const found = collision.buildingsNear(s.x, s.z, 220)
    .map((b) => ({ ...b, h: b.top - b.base }))
    .filter((b) => b.h >= s.minHeight && b.h <= s.maxHeight && b.w > 16 && b.d > 16 && b.inside(b.cx, b.cz))
    // nearest to the chosen point, with a little preference for taller roofs (a better view)
    .sort((a, b) => Math.hypot(a.cx - s.x, a.cz - s.z) - a.h * 2 - (Math.hypot(b.cx - s.x, b.cz - s.z) - b.h * 2));
  const heading = (x: number, z: number) => Math.atan2(s.lookX - x, s.lookZ - z);
  if (found.length) {
    const b = found[0];
    // a few metres from the centre towards the view, if that is still on the roof
    const hd = heading(b.cx, b.cz);
    let x = b.cx, z = b.cz;
    for (const d of [6, 4, 2]) {
      const tx = b.cx + Math.sin(hd) * d, tz = b.cz + Math.cos(hd) * d;
      // on the roof itself (not on a condenser or a housing), with room ahead
      if (b.inside(tx, tz) && b.inside(tx + Math.sin(hd) * 2, tz + Math.cos(hd) * 2) && Math.abs(collision.floorAt(tx, tz) - b.top) < 0.2) { x = tx; z = tz; break; }
    }
    if (Math.abs(collision.floorAt(x, z) - b.top) > 0.2) {
      // the middle is taken by something: the nearest free spot of the roof round it
      search: for (let r = 1; r < 12; r += 1) for (let a = 0; a < Math.PI * 2; a += 0.5) {
        const tx = b.cx + Math.cos(a) * r, tz = b.cz + Math.sin(a) * r;
        if (b.inside(tx, tz) && Math.abs(collision.floorAt(tx, tz) - b.top) < 0.2 && !collision.solidAt(tx, b.top + 0.9, tz)) { x = tx; z = tz; break search; }
      }
    }
    return { x, y: b.top, z, heading: hd };
  }
  // no suitable roof streamed in: start on the ground
  return { x: s.x, y: collision.floorAt(s.x, s.z), z: s.z, heading: heading(s.x, s.z) };
}
