import { describe, it, expect } from 'vitest';
import { Player, type PlayerInput } from '../src/player/Player';
import { powerAt } from '../src/weather/Weather';
import { boxWorld, BOUNDS } from './helpers';

const none: PlayerInput = { forward: 0, right: 0, up: false, down: false, boost: false, takeoff: false, sit: false, lie: false, yaw: Math.PI, pitch: 0 };
const run = (p: Player, seconds: number, fps: number, input: Partial<PlayerInput>, power = 0.9) => {
  const dt = 1 / fps;
  const frames = Math.round(seconds * fps);
  for (let f = 0; f < frames; f++) p.update(dt, { ...none, ...input }, powerAt(power));
};

describe('Player', () => {
  it('takes off with F and climbs with Space', () => {
    const p = new Player(boxWorld([]), BOUNDS);
    p.spawn(0, 0, 0, 0);
    p.update(1 / 60, { ...none, takeoff: true }, powerAt(0.6));
    expect(p.state).toBe('takeoff'); // (a short crouch first)
    run(p, 0.5, 60, {}, 0.6);
    expect(p.state).toBe('fly');
    run(p, 3, 60, { up: true }, 0.6);
    expect(p.position.y).toBeGreaterThan(8);
  });
  it('is frame-rate independent', () => {
    const a = new Player(boxWorld([]), BOUNDS), b = new Player(boxWorld([]), BOUNDS);
    for (const p of [a, b]) { p.spawn(0, 0, 0, 0); p.update(1 / 60, { ...none, takeoff: true }, powerAt(0.9)); run(p, 0.5, 60, {}); }
    run(a, 6, 30, { forward: 1, boost: true, up: true });
    run(b, 6, 144, { forward: 1, boost: true, up: true });
    expect(a.position.distanceTo(b.position)).toBeLessThan(0.3);
  });
  it('never exceeds the top speed of its power, and accelerates gently', () => {
    const p = new Player(boxWorld([]), BOUNDS);
    p.spawn(0, 50, 0, 0); p.setState('fly');
    let last = 0;
    for (let i = 0; i < 600; i++) {
      p.update(1 / 60, { ...none, forward: 1, boost: true }, powerAt(0.9));
      const v = p.horizontalSpeed;
      expect(v - last).toBeLessThan(0.2); // no jumps from one frame to the next
      last = v;
    }
    expect(last).toBeLessThanOrEqual(powerAt(0.9).maxSpeed + 0.01);
    expect(last).toBeGreaterThan(powerAt(0.9).maxSpeed * 0.8);
  });
  it('drifts down softly above the ceiling instead of falling', () => {
    const p = new Player(boxWorld([]), BOUNDS);
    p.spawn(0, 600, 0, 0); p.setState('fly');
    let lastY = p.position.y;
    for (let i = 0; i < 300; i++) {
      p.update(1 / 60, none, powerAt(0));
      expect(lastY - p.position.y).toBeLessThan(0.05); // under 3 m/s
      lastY = p.position.y;
    }
    expect(p.position.y).toBeLessThan(600);
    expect(p.state).toBe('fly');
  });
  it('does not fly through a building', () => {
    const p = new Player(boxWorld([[10, -50, 30, 50, 100]]), BOUNDS);
    p.spawn(0, 20, 0, 0); p.setState('fly');
    p.velocity.set(25, 0, 0);
    run(p, 3, 60, { forward: 1, boost: true, yaw: -Math.PI / 2 });
    expect(p.position.x).toBeLessThan(10);
  });
  it('lands on a roof with F and can sit and lie there', () => {
    const p = new Player(boxWorld([[-20, -20, 20, 20, 40]]), BOUNDS);
    p.spawn(0, 60, 0, 0); p.setState('fly');
    p.update(1 / 60, { ...none, takeoff: true }, powerAt(0.6));
    expect(p.state).toBe('landing');
    run(p, 20, 60, {}, 0.6);
    expect(p.state).toBe('ground');
    expect(p.position.y).toBeCloseTo(40, 1);
    p.update(1 / 60, { ...none, sit: true }, powerAt(0.6));
    expect(p.state).toBe('sit');
    p.update(1 / 60, { ...none, lie: true }, powerAt(0.6));
    expect(p.state).toBe('lie');
    run(p, 1, 60, {}, 0.6);
    p.update(1 / 60, { ...none, forward: 1 }, powerAt(0.6));
    expect(p.state).toBe('ground');
  });
  it('eases speed in and out: no step in speed, a glide when the input stops', () => {
    const p = new Player(boxWorld([]), BOUNDS);
    p.spawn(0, 80, 0, 0); p.setState('fly');
    const speeds: number[] = [];
    for (let i = 0; i < 240; i++) { p.update(1 / 60, { ...none, forward: 1 }, powerAt(0.65)); speeds.push(p.speed); }
    // acceleration rises and then falls again (an S-curve), not a constant ramp
    const acc = speeds.slice(1).map((v, i) => (v - speeds[i]) * 60);
    const peak = acc.indexOf(Math.max(...acc));
    expect(peak).toBeGreaterThan(2);
    expect(acc[acc.length - 1]).toBeLessThan(acc[peak] * 0.5);
    const top = p.speed;
    run(p, 1, 60, {}, 0.65);
    expect(p.speed).toBeGreaterThan(top * 0.3); // still gliding after a second
    run(p, 6, 60, {}, 0.65);
    expect(p.speed).toBeLessThan(0.5);
  });
  it('turns through an arc with inertia rather than snapping', () => {
    const p = new Player(boxWorld([]), BOUNDS);
    p.spawn(0, 80, 0, 0); p.setState('fly');
    run(p, 4, 60, { forward: 1, yaw: Math.PI }, 0.65); // flying along +z
    const v0 = p.velocity.clone().normalize();
    run(p, 0.25, 60, { forward: 1, yaw: Math.PI / 2 }, 0.65); // steer to -x
    const v1 = p.velocity.clone().normalize();
    const turned = Math.acos(Math.min(1, v0.dot(v1)));
    expect(turned).toBeGreaterThan(0.02);
    expect(turned).toBeLessThan(0.6);
    run(p, 3, 60, { forward: 1, yaw: Math.PI / 2 }, 0.65);
    expect(p.velocity.x).toBeLessThan(-5);
  });
  it('keeps its course in free look', () => {
    const p = new Player(boxWorld([]), BOUNDS);
    p.spawn(0, 80, 0, 0); p.setState('fly');
    run(p, 3, 60, { forward: 1, yaw: Math.PI, freeLook: true, pitch: 0.8 }, 0.65);
    expect(Math.abs(p.velocity.y)).toBeLessThan(0.5); // looking down in free look does not dive
  });
  it('catches itself when walking off a roof', () => {
    const p = new Player(boxWorld([[-5, -5, 5, 5, 40]]), BOUNDS);
    p.spawn(4.5, 40, 0, 0);
    run(p, 3, 60, { forward: 1, yaw: -Math.PI / 2 });
    expect(p.state).toBe('fly');
    expect(p.position.y).toBeGreaterThan(30);
  });
});
