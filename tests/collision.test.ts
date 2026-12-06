import { describe, it, expect } from 'vitest';
import { boxWorld } from './helpers';

describe('Collision', () => {
  const c = boxWorld([[0, 0, 20, 20, 30], [40, 0, 50, 10, 80]]);
  it('finds the floor: ground outside, roof inside', () => {
    expect(c.floorAt(-5, 5)).toBe(0);
    expect(c.floorAt(10, 10)).toBe(30);
    // below the roof, the roof is not a floor
    expect(c.floorAt(10, 10, 5, 0.5)).toBe(0);
  });
  it('pushes a cylinder out of a wall', () => {
    const out = { x: 0, z: 0, floor: -Infinity, hit: false };
    c.pushOut(0.1, 5, 10, 0.4, 1.8, 0.4, out); // just inside the west wall
    expect(out.hit).toBe(true);
    expect(out.x).toBeLessThanOrEqual(-0.39);
  });
  it('lets the body stand on a roof edge (step up)', () => {
    const out = { x: 0, z: 0, floor: -Infinity, hit: false };
    c.pushOut(5, 29.8, 5, 0.4, 1.8, 0.45, out);
    expect(out.floor).toBe(30);
  });
  it('stops a camera ray at a wall', () => {
    const d = c.raycast(-10, 5, 10, 1, 0, 0, 30, 0.3);
    expect(d).toBeGreaterThan(9.4);
    expect(d).toBeLessThan(10);
    expect(c.raycast(-10, 40, 10, 1, 0, 0, 30)).toBe(30); // over the roof: free
  });
  it('knows what is solid', () => {
    expect(c.solidAt(45, 50, 5)).toBe(true);
    expect(c.solidAt(45, 90, 5)).toBe(false);
    expect(c.solidAt(30, 5, 5)).toBe(false);
  });
});
