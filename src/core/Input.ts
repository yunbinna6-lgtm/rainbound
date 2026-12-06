// Keyboard, mouse (pointer lock) and wheel, read once per frame.

export type Action =
  | 'forward' | 'back' | 'left' | 'right' | 'up' | 'down' | 'boost'
  | 'takeoff' | 'sit' | 'lie' | 'camera' | 'weather' | 'hud' | 'pause' | 'look';

/** Default bindings (requirement §14). Shown in the settings panel. */
export const BINDINGS: Record<Action, string[]> = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  up: ['Space'],
  down: ['ControlLeft', 'ControlRight'],
  boost: ['ShiftLeft', 'ShiftRight'],
  takeoff: ['KeyF'],
  sit: ['KeyE'],
  lie: ['KeyQ'],
  camera: ['KeyC'],
  weather: ['KeyR'],
  hud: ['KeyH'],
  pause: ['Escape'],
  look: ['AltLeft', 'AltRight'],
};

export class Input {
  private down = new Set<string>();
  private pressed = new Set<string>();
  mouseDX = 0;
  mouseDY = 0;
  wheel = 0;
  /** time (ms) of the last mouse movement, for the camera's recentring */
  lastMouse = 0;
  enabled = true;
  locked = false;
  /** right mouse button held (free look) */
  rmb = false;

  constructor(private target: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      // Ctrl+W and friends must not close the tab while descending; Space must not scroll
      if (e.code === 'Space' || e.code.startsWith('Alt') || e.code.startsWith('Arrow') || (e.ctrlKey && ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'KeyR', 'KeyF', 'KeyE', 'KeyQ', 'KeyH'].includes(e.code))) e.preventDefault();
      if (!this.down.has(e.code)) this.pressed.add(e.code);
      this.down.add(e.code);
    }, { capture: true });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('blur', () => this.down.clear());
    target.addEventListener('mousemove', (e) => {
      if (!this.enabled) return;
      // without pointer lock the camera turns while a button is held (a fallback for browsers that refuse the lock)
      if (!this.locked && !e.buttons) return;
      this.mouseDX += e.movementX; this.mouseDY += e.movementY;
      if (e.movementX || e.movementY) this.lastMouse = performance.now();
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.enabled || !this.locked) return;
      if (e.target === target) return; // (already counted)
      this.mouseDX += e.movementX; this.mouseDY += e.movementY;
      this.lastMouse = performance.now();
    });
    target.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (!this.enabled) return;
      this.wheel += (e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY) / 100;
    }, { passive: false });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === target; });
    addEventListener('mousedown', (e) => { if (e.button === 2) this.rmb = true; });
    addEventListener('mouseup', (e) => { if (e.button === 2) this.rmb = false; });
    target.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  requestLock() {
    try {
      const r = this.target.requestPointerLock?.({ unadjustedMovement: true } as never) as unknown as Promise<void> | undefined;
      r?.catch?.(() => this.target.requestPointerLock?.());
    } catch { /* not allowed now: the camera then turns while dragging */ }
  }
  releaseLock() { if (document.pointerLockElement) document.exitPointerLock(); }

  held(a: Action) { return BINDINGS[a].some((k) => this.down.has(k)) || (a === 'look' && this.rmb); }
  /** True once per key press. */
  hit(a: Action) { return BINDINGS[a].some((k) => this.pressed.has(k)); }
  axis(neg: Action, pos: Action) { return (this.held(pos) ? 1 : 0) - (this.held(neg) ? 1 : 0); }

  /** Call at the end of each frame. */
  endFrame() { this.pressed.clear(); this.mouseDX = this.mouseDY = 0; this.wheel = 0; }
  clear() { this.down.clear(); this.pressed.clear(); this.mouseDX = this.mouseDY = 0; this.wheel = 0; }
}
