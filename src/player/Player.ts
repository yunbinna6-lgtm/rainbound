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

export type PlayerState = 'ground' | 'air' | 'fly' | 'landing' | 'sit' | 'lie';

export interface PlayerInput {
  forward: number; right: number;   // -1..1
  up: boolean; down: boolean; boost: boolean;
  takeoff: boolean; sit: boolean; lie: boolean; // pressed this frame
  /** camera yaw and pitch (rad): yaw 0 looks along -Z; pitch > 0 looks down */
  yaw: number; pitch: number;
}

const _v = new THREE.Vector3(), _w = new THREE.Vector3();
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
  private acc = 0;
  private push: Push = { x: 0, z: 0, floor: -Infinity, hit: false };
  private ability: PowerLevel = FLIGHT.levels[0];
  /** events of this frame, for sound and animation */
  events: string[] = [];
  /** how long the body has been falling without flying */
  private fallTime = 0;
  private input: PlayerInput | null = null;

  constructor(private collision: Collision, private bounds: Bounds) {}

  setState(s: PlayerState) {
    if (s === this.state) return;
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

  private takeOff() {
    this.setState('fly');
    this.velocity.y = Math.max(this.velocity.y, FLIGHT.takeoffSpeed);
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

  private stepFly(h: number, i: PlayerInput) {
    const ab = this.ability, v = this.velocity, p = this.position;
    const wish = this.wish(i, _w);
    const moving = wish.lengthSq() > 1e-4;
    this.boosting = i.boost && moving;
    const speed = this.boosting ? ab.maxSpeed : ab.cruiseSpeed;
    // looking down while flying forward dives a little, looking up climbs: the mouse steers as well
    const pitchSteer = moving && i.forward > 0 ? -Math.sin(i.pitch) * 0.55 * i.forward : 0;
    const want = _v.copy(wish).multiplyScalar(speed);
    want.y = pitchSteer * speed;
    if (i.up) want.y += ab.climb;
    if (i.down) want.y -= FLIGHT.descend;
    if (this.state === 'landing') { want.x *= 0.3; want.z *= 0.3; want.y = -Math.min(6, Math.max(1.2, (p.y - this.floor) * 0.6)); }

    // the ceiling the rain allows: the climb fades out under it, and above it the body sinks gently
    const ceil = ab.ceiling, soft = FLIGHT.ceilingSoftness;
    if (want.y > 0) want.y *= clamp((ceil - p.y) / soft, 0, 1);
    if (p.y > ceil) want.y = Math.min(want.y, -FLIGHT.ceilingSink * clamp((p.y - ceil) / soft, 0.3, 1));

    // horizontal: ease towards the wish within the acceleration limit; without input, glide to a stop
    const hv = Math.hypot(v.x, v.z);
    if (moving) {
      const k = 1 - Math.exp(-FLIGHT.responsiveness * h);
      let dx = (want.x - v.x) * k, dz = (want.z - v.z) * k;
      const lim = ab.accel * (this.boosting ? 1.3 : 1) * h, dl = Math.hypot(dx, dz);
      if (dl > lim) { dx *= lim / dl; dz *= lim / dl; }
      // inertia: the direction of travel turns at a limited rate
      const nx = v.x + dx, nz = v.z + dz;
      if (hv > 3) {
        const a0 = Math.atan2(v.x, v.z), a1 = Math.atan2(nx, nz), maxTurn = FLIGHT.maxTurnRate * h;
        const d = clamp(angleDiff(a0, a1), -maxTurn, maxTurn), nl = Math.hypot(nx, nz);
        v.x = Math.sin(a0 + d) * nl; v.z = Math.cos(a0 + d) * nl;
      } else { v.x = nx; v.z = nz; }
    } else {
      const f = Math.exp(-FLIGHT.idleDamping * h);
      v.x *= f; v.z *= f;
    }
    // vertical
    const kv = 1 - Math.exp(-FLIGHT.verticalDamping * h);
    v.y += clamp((want.y - v.y) * kv, -ab.accel * 1.5 * h, ab.accel * 1.5 * h);
    // a cushion of air near the ground: a descent eases off, so low flight is comfortable
    const above = p.y - this.floor;
    if (v.y < 0 && above < FLIGHT.groundCushion && this.state !== 'landing' && !i.down) v.y *= clamp(above / FLIGHT.groundCushion, 0.25, 1);

    this.move(h);
    this.floor = this.collision.floorAt(p.x, p.z, p.y, 0.6);
    if (p.y <= this.floor) {
      p.y = this.floor;
      // touching down slowly is a landing; skimming fast along the ground keeps flying
      const slow = Math.hypot(v.x, v.z) < FLIGHT.landSpeed;
      if (this.state === 'landing' || (slow && (i.down || !moving) && v.y <= 0)) { v.set(v.x * 0.3, 0, v.z * 0.3); this.setState('ground'); this.events.push('land'); }
      else v.y = Math.max(0, v.y);
    }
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
      if (hv > 1.5) targetHeading = Math.atan2(v.x, v.z);
      else targetHeading = Math.atan2(-Math.sin(i.yaw), -Math.cos(i.yaw)); // hovering: face where the camera looks
      const s = clamp((hv - FLIGHT.hoverSpeed) / (this.ability.cruiseSpeed - FLIGHT.hoverSpeed), 0, 1);
      // climbing steeply stands the body up; diving lays it down
      const climb = Math.atan2(v.y, Math.max(hv, 2));
      targetPitch = lerp(FLIGHT.hoverPitch, FLIGHT.cruisePitch, s) - climb * 0.55 * s + (this.boosting ? FLIGHT.boostPitch : 0);
      targetPitch = clamp(targetPitch, 0, 1.55);
      targetBank = clamp(-this.turnRate * FLIGHT.bankPerTurn * s, -FLIGHT.maxBank, FLIGHT.maxBank);
    } else if (this.state === 'ground' || this.state === 'air') {
      if (hv > 0.4) targetHeading = Math.atan2(v.x, v.z);
    }
    const k = 1 - Math.exp(-dt * FLIGHT.attitudeRate);
    const prev = this.heading;
    this.heading += angleDiff(this.heading, targetHeading) * (1 - Math.exp(-dt * (this.flying ? 2.4 : 9)));
    this.turnRate = lerp(this.turnRate, angleDiff(prev, this.heading) / Math.max(dt, 1e-3), 1 - Math.exp(-dt * 5));
    this.pitch = lerp(this.pitch, targetPitch, k);
    this.bank = lerp(this.bank, targetBank, k);
  }
}
