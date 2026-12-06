import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { Player, type PlayerInput } from '../src/player/Player';
import { FlightCamera } from '../src/camera/FlightCamera';
import { powerAt } from '../src/weather/Weather';
import { boxWorld, BOUNDS } from './helpers';

const none: PlayerInput = { forward: 0, right: 0, up: false, down: false, boost: false, takeoff: false, sit: false, lie: false, yaw: Math.PI, pitch: 0 };

describe('rooftop props', () => {
  // a roof at 40 m (−20..20), a fence along its east edge (x 19.8..20, 1.1 m high), a condenser (2 × 0.6, 0.95 m)
  const world = () => boxWorld([[-20, -20, 20, 20, 40]]);
  it('a fence stops a walker at the edge of the roof', () => {
    const c = world();
    // (the fence and the condenser are solids standing on the roof: base 40)
    addSolid(c, [19.8, -20, 20, 20], 40, 41.1);
    const p = new Player(c, BOUNDS);
    p.spawn(15, 40, 0, Math.PI / 2);
    for (let i = 0; i < 300; i++) p.update(1 / 60, { ...none, forward: 1, boost: true, yaw: -Math.PI / 2 }, powerAt(0.5)); // run east
    expect(p.state).toBe('ground');
    expect(p.position.x).toBeLessThan(19.8);
    expect(p.position.y).toBeCloseTo(40, 1);
  });
  it('a condenser is solid, and can be stood on', () => {
    const c = world();
    addSolid(c, [4, -1, 6, 1], 40, 40.95);
    const p = new Player(c, BOUNDS);
    p.spawn(0, 40, 0, Math.PI / 2);
    for (let i = 0; i < 240; i++) p.update(1 / 60, { ...none, forward: 1, yaw: -Math.PI / 2 }, powerAt(0.5));
    expect(p.position.x).toBeLessThan(4);
    expect(c.floorAt(5, 0, 41.5)).toBeCloseTo(40.95, 2);
  });
});

describe('camera', () => {
  it('rises over a wall right behind the body instead of pressing against it', () => {
    // a 3 m housing just behind the body on a roof
    const c = boxWorld([[-20, -20, 20, 20, 40], [-3, 1.2, 3, 4, 43]]);
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.25, 1000);
    const fc = new FlightCamera(cam, c);
    fc.snapBehind(Math.PI); // body faces −z, camera behind it on +z — into the housing
    fc.pitch = 0.1;
    const body = new THREE.Vector3(0, 40, 0);
    for (let i = 0; i < 180; i++) fc.update(1 / 60, { body, velocity: new THREE.Vector3(), flying: false, resting: null, maxSpeed: 10, yawRate: 0, accel: 0, hips: 0.95, mouseDX: 0, mouseDY: 0, wheel: 0, idleMs: 0, freeLook: false });
    const toBody = cam.position.distanceTo(new THREE.Vector3(0, 41.2, 0));
    expect(toBody).toBeGreaterThan(2.5);          // not pressed to the wall
    expect(c.solidAt(cam.position.x, cam.position.y, cam.position.z)).toBe(false);
    expect(cam.position.y).toBeGreaterThan(43);    // it went over the housing
  });
});

// a box solid standing on a roof (base > 0), added as its own tile
import type { Collision } from '../src/world/Collision';
let n = 1;
function addSolid(c: Collision, [x0, z0, x1, z1]: number[], base: number, top: number) {
  c.add(`s_${n++}`, {
    meta: new Float32Array([base, top, x0, z0, x1, z1]),
    ringIdx: new Uint32Array([0, 1]), ringOff: new Uint32Array([0, 4]),
    pts: new Float32Array([x0, z0, x1, z0, x1, z1, x0, z1]),
  });
}
