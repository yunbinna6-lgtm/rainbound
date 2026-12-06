// The cinematic third-person camera (2.0). It orbits a point just above and ahead of the body, on critically
// damped springs, so it trails a turn and settles without overshoot; it draws back when the body gathers speed
// and comes in when it slows; the field of view opens from 60° to 75° with speed; the body sits a little below
// the centre of the frame with the city ahead. Mouse look is immediate — the lag is in following the body.
//
//   follow     the view swings back behind the flight when the mouse rests
//   free look  (hold right mouse button or Alt) the view roams while the flight holds its course
//   rest       sitting or lying: a close, slowly drifting viewing camera
// No shake, no roll, no motion blur.
import * as THREE from 'three';
import { CAMERA } from '../config/flight';
import type { Collision } from '../world/Collision';

export type CameraMode = 'follow' | 'wide' | 'close';
const MODES: Record<CameraMode, { distance: number; height: number; fov: number }> = {
  follow: { distance: 1, height: 1, fov: 0 },
  wide: { distance: 1.7, height: 1.25, fov: 3 },
  close: { distance: 0.72, height: 0.7, fov: -3 },
};

export interface CameraContext {
  body: THREE.Vector3;        // feet
  velocity: THREE.Vector3;
  flying: boolean;
  resting: 'sit' | 'lie' | null;
  maxSpeed: number;
  yawRate: number;            // rad/s of the flight's turn
  accel: number;              // m/s² along the path
  hips: number;               // height of the pivot above the feet
  mouseDX: number; mouseDY: number; wheel: number;
  idleMs: number;             // since the mouse last moved
  freeLook: boolean;
}

const lerp = THREE.MathUtils.lerp, clamp = THREE.MathUtils.clamp, smooth = THREE.MathUtils.smoothstep;
const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** Critically damped spring for a vector (per-axis SmoothDamp). */
class Spring3 {
  readonly value = new THREE.Vector3();
  private vel = new THREE.Vector3();
  update(target: THREE.Vector3, time: number, dt: number) {
    const omega = 2 / Math.max(time, 1e-3), x = omega * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    for (const k of ['x', 'y', 'z'] as const) {
      const change = this.value[k] - target[k], temp = (this.vel[k] + omega * change) * dt;
      this.vel[k] = (this.vel[k] - omega * temp) * e;
      this.value[k] = target[k] + (change + temp) * e;
    }
    return this.value;
  }
  snap(v: THREE.Vector3) { this.value.copy(v); this.vel.set(0, 0, 0); }
}

const _t = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _o = new THREE.Vector3(), _r = new THREE.Vector3(), _look = new THREE.Vector3();

export class FlightCamera {
  /** yaw 0 looks along -Z */
  yaw = 0;
  /** > 0 looks down */
  pitch = 0.15;
  mode: CameraMode = 'follow';
  /** the zoom the player asked for (wheel), as a factor on the speed-dependent distance */
  zoom = 1;
  private focus = new Spring3();
  private side = 0;
  private distance = CAMERA.distance;
  private shown = CAMERA.distance;
  private fov = CAMERA.baseFov;
  private height = CAMERA.lift;
  private initialised = false;
  /** extra pitch to clear an obstacle behind the body (rad), eased */
  private avoid = 0;

  constructor(private camera: THREE.PerspectiveCamera, private collision: Collision) {}

  cycleMode() {
    const order: CameraMode[] = ['follow', 'wide', 'close'];
    this.mode = order[(order.indexOf(this.mode) + 1) % order.length];
    return this.mode;
  }

  /** Puts the camera behind a heading (heading 0 = facing +Z). */
  snapBehind(heading: number) {
    this.yaw = heading + Math.PI;
    this.initialised = false;
  }
  /** Sets the distance at once (scenes, tests). */
  setDistance(d: number) { this.zoom = d / CAMERA.distance; this.distance = this.shown = d; }

  update(dt: number, c: CameraContext) {
    const s = CAMERA.mouseSensitivity, lying = c.resting === 'lie';
    this.yaw -= c.mouseDX * s;
    this.pitch = clamp(this.pitch + c.mouseDY * s, lying ? -1.45 : CAMERA.minPitch, CAMERA.maxPitch);
    if (c.wheel) this.zoom = clamp(this.zoom * Math.exp(c.wheel * 0.12), CAMERA.minDistance / CAMERA.distance, CAMERA.maxDistance / CAMERA.distance);

    const v = c.velocity, hv = Math.hypot(v.x, v.z), speed = v.length();
    const sp = clamp(speed / Math.max(c.maxSpeed, 1), 0, 1), spEase = smooth(sp, 0, 1);
    const mode = MODES[this.mode];

    // ---- where to look: the body's centre, a little ahead along its motion
    const centre = c.resting === 'sit' ? 0.55 : lying ? 0.35 : c.flying ? c.hips : CAMERA.targetHeight;
    _t.set(c.body.x, c.body.y + centre, c.body.z);
    if (c.flying) _t.addScaledVector(v, CAMERA.lookAhead * spEase);
    if (!this.initialised) { this.focus.snap(_t); this.shown = this.distance; this.initialised = true; }
    // stiffer at speed so the body never slides out of frame, softer when hovering (a floaty feel)
    const followTime = c.flying ? lerp(CAMERA.followTimeSlow, CAMERA.followTimeFast, spEase) : c.resting ? 0.6 : 0.12;
    const focus = this.focus.update(_t, followTime, dt);
    const off = _o.subVectors(_t, focus), maxLag = 0.9 + 1.4 * spEase;
    if (off.length() > maxLag) focus.addScaledVector(off, 1 - maxLag / off.length());

    // ---- follow: the view swings round behind the flight when the mouse rests (not in free look)
    const idle = c.idleMs / 1000;
    if (c.flying && !c.freeLook && hv > 2.5 && idle > CAMERA.autoYawDelay) {
      const behind = Math.atan2(v.x, v.z) + Math.PI;
      const k = 1 - Math.exp(-dt * CAMERA.autoYawRate * smooth(hv, 2.5, 9) * smooth(idle, CAMERA.autoYawDelay, CAMERA.autoYawDelay + 1));
      this.yaw += angleDiff(this.yaw, behind) * k;
      const climb = Math.atan2(v.y, Math.max(hv, 1));
      this.pitch = lerp(this.pitch, clamp(CAMERA.cruisePitch - climb * 0.35, -0.2, 0.5), k * 0.6);
    } else if (!c.flying && !c.resting && hv > 0.8 && idle > CAMERA.autoYawDelay + 1) {
      this.yaw += angleDiff(this.yaw, Math.atan2(v.x, v.z) + Math.PI) * (1 - Math.exp(-dt * 0.8));
    }
    // resting: a slow drift round the body once the mouse has been still for a while
    if (c.resting && idle > 8) this.yaw += dt * 0.025 * smooth(idle, 8, 12);

    // ---- distance and height: back when fast, in when slow; stretched by acceleration, drawn in by braking
    const baseDist = c.resting ? CAMERA.restDistance : c.flying ? lerp(CAMERA.hoverDistance, CAMERA.fastDistance, spEase) : CAMERA.groundDistance;
    const accelStretch = c.flying ? clamp(c.accel * CAMERA.accelStretch, -0.5, 0.6) : 0;
    const wantDist = (baseDist + accelStretch) * this.zoom * mode.distance;
    this.distance = lerp(this.distance, wantDist, 1 - Math.exp(-dt * CAMERA.zoomRate));
    const wantHeight = (c.resting ? 0.6 : c.flying ? lerp(CAMERA.hoverHeight, CAMERA.fastHeight, spEase) : CAMERA.lift) * mode.height;
    this.height = lerp(this.height, wantHeight, 1 - Math.exp(-dt * 2));
    // in a turn the view swings a little to the outside, showing where the turn goes
    const wantSide = c.flying ? clamp(-c.yawRate * CAMERA.turnSwing * spEase, -1.4, 1.4) + CAMERA.flightSide * spEase : 0;
    this.side = lerp(this.side, wantSide, 1 - Math.exp(-dt * 1.6));

    // ---- place the camera on its orbit
    _r.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const origin = _p.copy(focus).addScaledVector(_r, this.side);
    origin.y += this.height * 0.4;
    const dist = this.distance, reach = dist + this.height * 0.6;
    const boom = (pitch: number) => {
      _d.set(Math.sin(this.yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(this.yaw) * Math.cos(pitch));
      return this.collision.raycast(origin.x, origin.y, origin.z, _d.x, _d.y, _d.z, reach, CAMERA.wallMargin);
    };
    // a wall right behind the body (a stair housing, the side of a tower): rather than pressing the lens to it,
    // the view rises over it — looking down a little more until the boom is free again, and easing back after
    let wantAvoid = 0;
    if (boom(this.pitch) < Math.min(reach * 0.6, CAMERA.avoidBelow)) {
      wantAvoid = CAMERA.avoidSteps[CAMERA.avoidSteps.length - 1];
      for (const step of CAMERA.avoidSteps) if (boom(Math.min(this.pitch + step, 1.45)) >= reach * 0.85) { wantAvoid = step; break; }
    }
    this.avoid = lerp(this.avoid, wantAvoid, 1 - Math.exp(-dt * (wantAvoid > this.avoid ? 3.5 : 1.0)));
    const pitchNow = Math.min(this.pitch + this.avoid, 1.45);
    const free = boom(pitchNow);
    const want = Math.max(0.5, free);
    this.shown = want < this.shown ? want : lerp(this.shown, want, 1 - Math.exp(-dt * 2.2));
    const k = this.shown / Math.max(dist, 1e-3);
    this.camera.position.copy(origin).addScaledVector(_d, this.shown);
    this.camera.position.y += this.height * 0.6 * Math.min(1, k);
    _look.copy(focus).addScaledVector(_r, this.side * 0.6);
    _look.y += CAMERA.composeUp * (c.resting ? 0.4 : 1) * Math.min(1, k + 0.3);
    this.camera.up.set(0, 1, 0); // (never a roll)
    this.camera.lookAt(_look);

    // ---- field of view: 60° at rest, opening to 75° at top speed
    const fov = CAMERA.baseFov + mode.fov + (c.flying ? (CAMERA.maxFov - CAMERA.baseFov) * spEase * spEase : 0);
    this.fov = lerp(this.fov, fov, 1 - Math.exp(-dt * 1.4));
    if (Math.abs(this.camera.fov - this.fov) > 0.01) { this.camera.fov = this.fov; this.camera.updateProjectionMatrix(); }
    this.camera.updateMatrixWorld();
  }
}
