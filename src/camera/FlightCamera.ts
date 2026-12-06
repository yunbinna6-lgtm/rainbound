// The third-person camera: behind and a little above the body, the whole body in frame, the city wide in
// front. It follows with a soft lag, swings back behind the direction of flight when the mouse rests, widens
// a little with speed, and never goes through a wall. No shake, no roll: long sessions stay comfortable.
import * as THREE from 'three';
import { CAMERA } from '../config/flight';
import type { Collision } from '../world/Collision';

export type CameraMode = 'follow' | 'wide' | 'close';
const MODES: Record<CameraMode, { distance: number; lift: number; side: number; fov: number }> = {
  follow: { distance: 1, lift: 1, side: 0, fov: 0 },
  wide: { distance: 1.9, lift: 0.6, side: 0, fov: 4 },
  close: { distance: 0.55, lift: 0.55, side: 0.55, fov: -4 },
};

const _target = new THREE.Vector3(), _dir = new THREE.Vector3(), _pos = new THREE.Vector3(), _right = new THREE.Vector3();
const lerp = THREE.MathUtils.lerp, clamp = THREE.MathUtils.clamp;
const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

export class FlightCamera {
  /** yaw 0 looks along -Z */
  yaw = 0;
  /** > 0 looks down */
  pitch = 0.18;
  mode: CameraMode = 'follow';
  distance = CAMERA.distance;
  wantDistance = CAMERA.distance;
  private shown = CAMERA.distance; // distance after collision, eased
  private focus = new THREE.Vector3();
  private fov = CAMERA.baseFov;
  private initialised = false;
  /** lying down: let the view turn to the sky */
  freeLook = false;

  constructor(private camera: THREE.PerspectiveCamera, private collision: Collision) {}

  cycleMode() {
    const order: CameraMode[] = ['follow', 'wide', 'close'];
    this.mode = order[(order.indexOf(this.mode) + 1) % order.length];
    return this.mode;
  }

  snapBehind(heading: number) {
    // heading 0 = facing +Z; the camera behind it looks along +Z, i.e. yaw = PI
    this.yaw = heading + Math.PI;
    this.initialised = false;
  }

  /**
   * body: the player's position (feet); velocity of the body; heading of the body; flying: in the air;
   * mouse: pixels moved this frame; wheel: notches; idleMs: since the mouse last moved.
   */
  update(dt: number, body: THREE.Vector3, velocity: THREE.Vector3, _heading: number, flying: boolean, maxSpeed: number,
    mouseDX: number, mouseDY: number, wheel: number, idleMs: number, targetHeight = CAMERA.targetHeight) {
    const s = CAMERA.mouseSensitivity;
    this.yaw -= mouseDX * s;
    this.pitch = clamp(this.pitch + mouseDY * s, this.freeLook ? -1.5 : CAMERA.minPitch, CAMERA.maxPitch);
    if (wheel) this.wantDistance = clamp(this.wantDistance * Math.exp(wheel * 0.12), CAMERA.minDistance, CAMERA.maxDistance);
    this.distance = lerp(this.distance, this.wantDistance, 1 - Math.exp(-dt * CAMERA.zoomRate));

    // when the mouse rests and the body flies on, the view swings round behind it
    const hv = Math.hypot(velocity.x, velocity.z);
    if (flying && hv > 3.5 && idleMs > CAMERA.autoYawDelay * 1000) {
      const behind = Math.atan2(velocity.x, velocity.z) + Math.PI;
      const k = 1 - Math.exp(-dt * CAMERA.autoYawRate * clamp((hv - 3.5) / 6, 0, 1));
      this.yaw += angleDiff(this.yaw, behind) * k;
      // and levels out a little towards a pleasant downward look
      this.pitch = lerp(this.pitch, clamp(this.pitch, 0.05, 0.35), k * 0.5);
    }

    // the point looked at follows the body with a soft lag (more lag in fast flight: a sense of speed)
    _target.set(body.x, body.y + targetHeight, body.z);
    if (!this.initialised) { this.focus.copy(_target); this.initialised = true; this.shown = this.distance; }
    const rate = CAMERA.followRate * (flying ? lerp(1, 0.55, clamp(hv / Math.max(maxSpeed, 1), 0, 1)) : 1.6);
    this.focus.lerp(_target, 1 - Math.exp(-dt * rate));
    // never let the body leave the frame however fast it goes
    const off = _pos.subVectors(_target, this.focus), maxLag = 1.6 + this.distance * 0.18;
    if (off.length() > maxLag) this.focus.addScaledVector(off, 1 - maxLag / off.length());

    const mode = MODES[this.mode];
    const dist = this.distance * mode.distance;
    // direction from the focus to the camera
    _dir.set(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
    _right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const lift = CAMERA.lift * mode.lift;
    const origin = _pos.copy(this.focus).addScaledVector(_right, mode.side * 0.6);
    origin.y += lift * 0.35;

    // collision: the boom is shortened to what is free, quickly in and slowly out
    const free = this.collision.raycast(origin.x, origin.y, origin.z, _dir.x, _dir.y, _dir.z, dist + lift * 0.65, CAMERA.wallMargin);
    const want = Math.max(0.6, free);
    this.shown = want < this.shown ? want : lerp(this.shown, want, 1 - Math.exp(-dt * 2.5));
    this.camera.position.copy(origin).addScaledVector(_dir, this.shown);
    this.camera.position.y += lift * 0.65 * (this.shown / Math.max(dist, 1e-3));
    // look slightly above the body so it sits a little below the centre, the city ahead filling the frame
    const look = _target.copy(this.focus).addScaledVector(_right, mode.side * 0.6);
    look.y += 0.35;
    this.camera.lookAt(look);

    // field of view widens a little with speed
    const sp = clamp(velocity.length() / Math.max(maxSpeed, 1), 0, 1);
    const fov = CAMERA.baseFov + mode.fov + CAMERA.speedFov * sp * sp;
    this.fov = lerp(this.fov, fov, 1 - Math.exp(-dt * 1.5));
    if (Math.abs(this.camera.fov - this.fov) > 0.01) { this.camera.fov = this.fov; this.camera.updateProjectionMatrix(); }
    this.camera.updateMatrixWorld();
  }
}
