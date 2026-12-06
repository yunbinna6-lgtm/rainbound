// The player's body: where it is, how it moves, and what state it is in. Physics runs at a fixed step
// (frame-rate independent); the character model is posed from the result once per frame.
//
//   ground  walking and running, with gravity and steps
//   air     a jump or a fall (turns into flight by itself after a moment: nobody plummets in this game)
//   fly     free flight (cruise, boost, hover), with inertia and soft limits from the rain's power
//   landing F in the air: a gentle autopilot descent to whatever is below
//   sit     sitting on the ground or a roof
//   lie     lying on the back, looking at the sky
import * as THREE from 'three';
import { FLIGHT } from '../config/flight';
import type { Collision, Push } from '../world/Collision';
import type { Bounds } from '../city/City';
import type { PowerLevel } from '../config/flight';

export type PlayerState = 'ground' | 'takeoff' | 'air' | 'fly' | 'landing' | 'sit' | 'lie';

export interface PlayerInput {
  forward: number; right: number;   // -1..1
  up: boolean; down: boolean; boost: boolean;
  takeoff: boolean; sit: boolean; lie: boolean; // pressed this frame
  /** steering yaw and pitch (rad): yaw 0 looks along -Z; pitch > 0 looks down (the camera's, or held in free look) */
  yaw: number; pitch: number;
  /** free look: the camera roams while the flight keeps its course */
  freeLook?: boolean;
}

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _u = new THREE.Vector3();

/** Critically damped approach of `cur` to `target` (Unity's SmoothDamp): returns [value, velocity]. */
export function smoothDamp(cur: number, target: number, vel: number, time: number, maxRate: number, dt: number): [number, number] {
  const t = Math.max(1e-4, time), omega = 2 / t, x = omega * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  let change = cur - target;
  const maxChange = maxRate * t;
  change = Math.max(-maxChange, Math.min(maxChange, change));
  const to = cur - change, temp = (vel + omega * change) * dt;
  let nv = (vel - omega * temp) * e, out = to + (change + temp) * e;
  if ((target - cur > 0) === (out > target)) { out = target; nv = (out - target) / dt; }
  return [out, nv];
}
const lerp = THREE.MathUtils.lerp, clamp = THREE.MathUtils.clamp;
const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

export class Player {
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  state: PlayerState = 'ground';
  /** facing (rad, world yaw: 0 = +Z) */
  heading = 0;
  /** visual attitude */
  pitch = 0; bank = 0;
  /** seconds in the current state */
  stateTime = 0;
  /** height of the floor below */
  floor = 0;
  grounded = true;
  boosting = false;
  /** rate of turn of the velocity (rad/s), for the bank */
  private turnRate = 0;
  /** flight: direction of travel (unit), speed along it, and its smoothing state */
  readonly flyDir = new THREE.Vector3(0, 0, 1);
  flySpeed = 0;
  private flySpeedVel = 0;
  /** angular velocities of the direction of travel (rad/s) */
  yawRate = 0; pitchRate = 0;
  /** filtered acceleration along the path (m/s²): + gathering speed, - slowing */
  accelLong = 0;
  /** flight path angle (rad): + climbing */
  climbAngle = 0;
  /** speed at the last touchdown (for the landing's weight) */
  landingSpeed = 0;
  private acc = 0;
  private push: Push = { x: 0, z: 0, floor: -Infinity, hit: false };
  private ability: PowerLevel = FLIGHT.levels[0];
  /** events of this frame, for sound and animation */
  events: string[] = [];
  /** how long the body has been falling without flying */
  private fallTime = 0;
  private input: PlayerInput | null = null;

  constructor(private collision: Collision, private bounds: Bounds) {}

  /** Take the flight's speed and direction from the current velocity (entering flight from another state). */
  syncFlight() {
    const l = this.velocity.length();
    this.flySpeed = l; this.flySpeedVel = 0;
    if (l > 0.05) this.flyDir.copy(this.velocity).divideScalar(l);
    else this.flyDir.set(Math.sin(this.heading), 0, Math.cos(this.heading));
  }

  setState(s: PlayerState) {
    if (s === this.state) return;
    if ((s === 'fly' || s === 'landing') && !(this.state === 'fly' || this.state === 'landing')) { this.events.push(`${this.state}>${s}`); this.state = s; this.stateTime = 0; this.syncFlight(); return; }
    this.events.push(`${this.state}>${s}`);
    this.state = s; this.stateTime = 0;
  }

  spawn(x: number, y: number, z: number, heading: number) {
    this.position.set(x, y, z);
    this.velocity.set(0, 0, 0);
    this.heading = heading;
    this.setState('ground');
  }

  get speed() { return this.velocity.length(); }
  get horizontalSpeed() { return Math.hypot(this.velocity.x, this.velocity.z); }
  get altitudeAboveGround() { return this.position.y - this.floor; }
  get flying() { return this.state === 'fly' || this.state === 'landing'; }
  get resting() { return this.state === 'sit' || this.state === 'lie'; }
  get maxSpeed() { return this.ability.maxSpeed; }

  update(dt: number, input: PlayerInput, ability: PowerLevel) {
    this.events.length = 0;
    this.ability = ability;
    this.input = input;
    this.handleButtons(input);
    this.acc += Math.min(dt, 0.1);
    const h = FLIGHT.fixedStep;
    while (this.acc >= h) { this.step(h); this.acc -= h; }
    this.updateAttitude(dt);
  }

  private handleButtons(i: PlayerInput) {
    const s = this.state;
    if (i.takeoff) {
      if (s === 'ground' || s === 'sit' || s === 'lie') { this.takeOff(); return; }
      if (s === 'fly' || s === 'air') { this.setState('landing'); return; }
      if (s === 'landing') { this.setState('fly'); return; }
    }
    if (i.sit) {
      if (s === 'ground' && this.horizontalSpeed < 1.5) { this.setState('sit'); this.velocity.set(0, 0, 0); }
      else if (s === 'sit') this.setState('ground');
      else if (s === 'lie') this.setState('sit');
    }
    if (i.lie) {
      if ((s === 'ground' && this.horizontalSpeed < 1.5) || s === 'sit') { this.setState('lie'); this.velocity.set(0, 0, 0); }
      else if (s === 'lie') this.setState('ground');
    }
    // moving while resting stands up; Space while resting takes off
    if ((s === 'sit' || s === 'lie') && this.stateTime > 0.6 && (Math.abs(i.forward) + Math.abs(i.right) > 0)) this.setState('ground');
    if ((s === 'sit' || s === 'lie') && i.up && this.stateTime > 0.6) this.takeOff();
  }

  /** F on the ground: a short crouch to gather the body, then up. */
  private takeOff() {
    this.setState('takeoff');
    this.events.push('takeoff-prep');
  }
  private launch() {
    this.setState('fly');
    this.velocity.y = Math.max(this.velocity.y, FLIGHT.takeoffSpeed);
    this.syncFlight();
    this.events.push('takeoff');
  }

  /** wish direction from the stick, in world space (horizontal, unit or zero) */
  private wish(i: PlayerInput, out: THREE.Vector3) {
    // camera yaw 0 looks along -Z: its forward is (-sin yaw, 0, -cos yaw)
    const fx = -Math.sin(i.yaw), fz = -Math.cos(i.yaw);
    const rx = -fz, rz = fx; // right = forward × up
    out.set(fx * i.forward + rx * i.right, 0, fz * i.forward + rz * i.right);
    const l = out.length();
    return l > 1e-3 ? out.divideScalar(Math.max(1, l)) : out.set(0, 0, 0);
  }

  private step(h: number) {
    const i = this.input!;
    this.stateTime += h;
    switch (this.state) {
      case 'ground': this.stepGround(h, i); break;
      case 'air': this.stepAir(h, i); break;
      case 'fly': case 'landing': this.stepFly(h, i); break;
      case 'sit': case 'lie': this.velocity.set(0, 0, 0); this.snapToFloor(); break;
      case 'takeoff':
        this.velocity.multiplyScalar(Math.exp(-h * 8)); this.velocity.y = 0; this.move(h); this.snapToFloor();
        if (this.stateTime > FLIGHT.takeoffPrep) this.launch();
        break;
    }
    this.keepInBounds(h);
  }

  private snapToFloor() {
    this.floor = this.collision.floorAt(this.position.x, this.position.z, this.position.y + 0.1, FLIGHT.stepUp);
    this.position.y = this.floor;
  }

  private stepGround(h: number, i: PlayerInput) {
    const wish = this.wish(i, _w);
    const target = (i.boost ? FLIGHT.runSpeed : FLIGHT.runSpeed * 0.62) * Math.min(1, wish.length());
    const want = _v.copy(wish).normalize().multiplyScalar(target);
    if (wish.lengthSq() < 1e-6) want.set(0, 0, 0);
    const k = 1 - Math.exp(-FLIGHT.groundAccel * h / 4);
    this.velocity.x = lerp(this.velocity.x, want.x, k);
    this.velocity.z = lerp(this.velocity.z, want.z, k);
    this.velocity.y = 0;
    this.move(h);
    const floor = this.collision.floorAt(this.position.x, this.position.z, this.position.y, FLIGHT.stepUp);
    this.floor = floor;
    if (this.position.y - floor > 0.3) { this.setState('air'); this.fallTime = 0; return; }
    this.position.y = floor;
    if (i.up && this.stateTime > 0.15) { this.velocity.y = FLIGHT.jumpSpeed; this.setState('air'); this.fallTime = 0; this.events.push('jump'); }
  }

  private stepAir(h: number, i: PlayerInput) {
    const wish = this.wish(i, _w);
    this.velocity.x += wish.x * 4 * h; this.velocity.z += wish.z * 4 * h;
    this.velocity.y -= FLIGHT.gravity * h;
    this.move(h);
    if (this.velocity.y < 0) this.fallTime += h;
    // holding Space in the air, or falling for a moment: the rain catches the body
    if ((i.up && this.velocity.y < 1.5) || this.fallTime > 0.45) { this.setState('fly'); this.events.push('catch'); return; }
    this.floor = this.collision.floorAt(this.position.x, this.position.z, this.position.y, FLIGHT.stepUp);
    if (this.position.y <= this.floor) { this.position.y = this.floor; this.velocity.y = 0; this.setState('ground'); this.events.push('land'); }
  }

  /**
   * Flight. Speed and direction are eased separately: the speed along a smooth curve (critically damped, quicker to
   * gather than to fade), the direction of travel turning with an angular velocity of its own, limited and smoothed,
   * so a turn has a beginning, a middle and an end. Collisions feed back into both.
   */
  private stepFly(h: number, i: PlayerInput) {
    const ab = this.ability, v = this.velocity, p = this.position;
    const wish = this.wish(i, _w);
    const moving = wish.lengthSq() > 1e-4;
    this.boosting = i.boost && moving;
    const cruise = this.boosting ? ab.maxSpeed : ab.cruiseSpeed;
    // looking down while flying forward dives, looking up climbs: the view steers the flight (not in free look)
    const pitchSteer = moving && i.forward > 0 && !i.freeLook ? -Math.sin(i.pitch) * FLIGHT.pitchSteer * i.forward : 0;
    const want = _v.copy(wish).multiplyScalar(cruise);
    want.y = pitchSteer * cruise;
    if (i.up) want.y += ab.climb;
    if (i.down) want.y -= FLIGHT.descend;
    if (this.state === 'landing') { want.x *= 0.3; want.z *= 0.3; want.y = -Math.min(6, Math.max(1.2, (p.y - this.floor) * 0.6)); }
    // the ceiling the rain allows: the climb fades out under it, and above it the body sinks gently
    const ceil = ab.ceiling, soft = FLIGHT.ceilingSoftness;
    if (want.y > 0) want.y *= clamp((ceil - p.y) / soft, 0, 1);
    if (p.y > ceil) want.y = Math.min(want.y, -FLIGHT.ceilingSink * clamp((p.y - ceil) / soft, 0.3, 1));
    // a cushion of air near the ground: a descent eases off, so low flight is comfortable
    const above = p.y - this.floor;
    if (want.y < 0 && above < FLIGHT.groundCushion && this.state !== 'landing' && !i.down) want.y *= clamp(above / FLIGHT.groundCushion, 0, 1);

    // ---- speed: a critically damped ease towards the wanted speed (an S-curve, never a step)
    const wantSpeed = want.length();
    const dir = this.flyDir;
    const reversing = moving && dir.dot(_u.copy(want).normalize()) < -0.2 && this.flySpeed > 2;
    const gathering = wantSpeed > this.flySpeed;
    const tau = gathering ? FLIGHT.speedUpTime * (this.boosting ? 0.8 : 1) : reversing ? FLIGHT.brakeTime : moving || i.up || i.down ? FLIGHT.speedDownTime : FLIGHT.glideTime;
    const target = reversing ? 0 : wantSpeed;
    const before = this.flySpeed;
    [this.flySpeed, this.flySpeedVel] = smoothDamp(this.flySpeed, target, this.flySpeedVel, tau, ab.accel * (this.boosting ? 1.3 : 1), h);
    this.flySpeed = Math.max(0, this.flySpeed);
    this.accelLong = lerp(this.accelLong, (this.flySpeed - before) / h, 1 - Math.exp(-h * 6));

    // ---- direction: yaw and pitch of travel turn with their own angular velocity
    if (wantSpeed > 0.15 && !reversing) {
      const wy = Math.atan2(want.x, want.z), wp = Math.atan2(want.y, Math.hypot(want.x, want.z));
      const cy = Math.atan2(dir.x, dir.z), cp = Math.asin(clamp(dir.y, -1, 1));
      const sp = clamp(this.flySpeed / Math.max(ab.maxSpeed, 1), 0, 1);
      const maxRate = lerp(FLIGHT.turnRateSlow, FLIGHT.turnRateFast, sp); // heavier at speed: inertia
      const wantYawRate = clamp(angleDiff(cy, wy) * FLIGHT.turnGain, -maxRate, maxRate);
      const wantPitchRate = clamp((wp - cp) * FLIGHT.turnGain, -maxRate, maxRate);
      const k = 1 - Math.exp(-h * FLIGHT.turnResponse);
      this.yawRate = lerp(this.yawRate, wantYawRate, k);
      this.pitchRate = lerp(this.pitchRate, wantPitchRate, k);
      // a body that is barely moving can face anywhere: let the direction follow the wish at once
      if (this.flySpeed < 1) { dir.copy(want).normalize(); this.yawRate *= 0.9; }
      else {
        const ny = cy + this.yawRate * h, np = clamp(cp + this.pitchRate * h, -1.45, 1.45);
        dir.set(Math.sin(ny) * Math.cos(np), Math.sin(np), Math.cos(ny) * Math.cos(np));
      }
    } else {
      this.yawRate = lerp(this.yawRate, 0, 1 - Math.exp(-h * 4));
      this.pitchRate = lerp(this.pitchRate, 0, 1 - Math.exp(-h * 4));
      // without input the glide levels out
      if (Math.abs(dir.y) > 0.01 && !i.up && !i.down) { dir.y *= Math.exp(-h * 1.5); dir.normalize(); }
    }
    v.copy(dir).multiplyScalar(this.flySpeed);

    this.move(h);
    // what the walls and the ground left of the motion becomes the flight's own speed and direction
    const vl = v.length();
    if (vl > 0.05) { this.flySpeed = vl; dir.copy(v).divideScalar(vl); } else this.flySpeed = vl;
    this.floor = this.collision.floorAt(p.x, p.z, p.y, 0.6);
    if (p.y <= this.floor) {
      p.y = this.floor;
      // touching down slowly is a landing; skimming fast along the ground keeps flying
      const slow = Math.hypot(v.x, v.z) < FLIGHT.landSpeed;
      if (this.state === 'landing' || (slow && (i.down || !moving) && v.y <= 0)) {
        this.landingSpeed = v.length();
        v.set(v.x * 0.3, 0, v.z * 0.3); this.setState('ground'); this.events.push('land');
      } else if (dir.y < 0) { dir.y = 0; dir.normalize(); v.y = 0; }
    }
    this.climbAngle = Math.atan2(v.y, Math.max(Math.hypot(v.x, v.z), 0.5));
  }

  /** Integrate the position, then push the body out of walls (sliding along them). */
  private move(h: number) {
    const p = this.position, v = this.velocity, r = FLIGHT.radius;
    // sub-steps so that a fast body never tunnels through a thin wall
    const dist = v.length() * h, n = Math.max(1, Math.ceil(dist / (r * 0.8)));
    for (let k = 0; k < n; k++) {
      p.addScaledVector(v, h / n);
      const res = this.collision.pushOut(p.x, p.y, p.z, r, FLIGHT.height, this.state === 'ground' ? FLIGHT.stepUp : 0.25, this.push);
      if (res.hit) {
        const nx = res.x - p.x, nz = res.z - p.z, l = Math.hypot(nx, nz);
        if (l > 1e-6) {
          // remove the part of the velocity that goes into the wall
          const ux = nx / l, uz = nz / l, into = v.x * ux + v.z * uz;
          if (into < 0) {
            if (this.flying && into < -6) this.events.push('bump');
            v.x -= into * ux; v.z -= into * uz;
            if (this.flying) { v.x *= 0.92; v.z *= 0.92; }
          }
        }
        p.x = res.x; p.z = res.z;
      }
      if (res.floor > p.y && res.floor - p.y < 0.6) p.y = res.floor;
    }
    // never under the ground, never inside a roof
    const ground = this.collision.groundAt(p.x, p.z);
    if (p.y < ground) { p.y = ground; if (v.y < 0) v.y = 0; }
    if (this.collision.solidAt(p.x, p.y + 0.05, p.z)) {
      const roof = this.collision.roofAt(p.x, p.z);
      if (roof > p.y && roof - p.y < 3) { p.y = roof; if (v.y < 0) v.y = 0; }
    }
  }

  private keepInBounds(h: number) {
    const b = this.bounds, m = FLIGHT.boundaryMargin, p = this.position, v = this.velocity;
    const push = (d: number) => (d > 0 ? d * d * 0.02 : 0);
    v.x += (push(b.minX + m - p.x) - push(p.x - (b.maxX - m))) * h * 30;
    v.z += (push(b.minZ + m - p.z) - push(p.z - (b.maxZ - m))) * h * 30;
    p.x = clamp(p.x, b.minX + 20, b.maxX - 20);
    p.z = clamp(p.z, b.minZ + 20, b.maxZ - 20);
  }

  /** The body's look: facing, lean and bank, eased. */
  private updateAttitude(dt: number) {
    const i = this.input!, v = this.velocity, hv = this.horizontalSpeed;
    let targetHeading = this.heading, targetPitch = 0, targetBank = 0;
    if (this.flying) {
      // the body faces its travel; hovering, it turns slowly to where it is steered
      if (hv > 1.2) targetHeading = Math.atan2(v.x, v.z);
      else targetHeading = Math.atan2(-Math.sin(i.yaw), -Math.cos(i.yaw));
      const ab = this.ability;
      const s = THREE.MathUtils.smoothstep(hv, FLIGHT.hoverSpeed, Math.max(FLIGHT.hoverSpeed + 1, ab.cruiseSpeed * 0.85));
      // lies along its path when fast: climbing raises the head, diving lowers it; gathering speed lays the body
      // flatter, slowing lifts the chest (legs swing under: the pose does that part)
      const lean = clamp(this.accelLong * FLIGHT.accelLean, -FLIGHT.maxDecelLift, FLIGHT.maxAccelLean);
      targetPitch = lerp(FLIGHT.hoverPitch, FLIGHT.cruisePitch, s) - this.climbAngle * FLIGHT.climbFollow * s + lean * (0.3 + 0.7 * s) + (this.boosting ? FLIGHT.boostPitch * s : 0);
      targetPitch = clamp(targetPitch, -0.1, 1.6);
      // coordinated bank: the tilt that would carry the turn (tan b = v·ω / g), a little less, eased
      targetBank = clamp(-Math.atan((hv * this.yawRate) / 9.81) * FLIGHT.bankAmount, -FLIGHT.maxBank, FLIGHT.maxBank) * s;
    } else if (this.state === 'ground' || this.state === 'air') {
      if (hv > 0.4) targetHeading = Math.atan2(v.x, v.z);
    }
    const k = 1 - Math.exp(-dt * FLIGHT.attitudeRate);
    const prev = this.heading;
    this.heading += angleDiff(this.heading, targetHeading) * (1 - Math.exp(-dt * (this.flying ? (hv > 1.2 ? 5 : 1.8) : 9)));
    this.turnRate = lerp(this.turnRate, angleDiff(prev, this.heading) / Math.max(dt, 1e-3), 1 - Math.exp(-dt * 5));
    this.pitch = lerp(this.pitch, targetPitch, k);
    this.bank = lerp(this.bank, targetBank, 1 - Math.exp(-dt * FLIGHT.bankRate));
  }
}
