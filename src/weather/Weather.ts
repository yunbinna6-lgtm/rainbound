// The weather: one continuous precipitation intensity drives everything — the clouds, the wet streets, the
// sound, and the flight power. It drifts through a cycle on its own (clear → cloudy → light rain → heavy
// rain → storm → clearing) and can be set by hand (R) for development and for simply enjoying a mood.
import { FLIGHT, type PowerLevel } from '../config/flight';

export interface WeatherState {
  /** precipitation intensity 0..1 */
  rain: number;
  /** cloud coverage 0..1 */
  cover: number;
  /** wetness of the streets 0..1 (lags behind the rain: streets dry slowly) */
  wet: number;
  /** 0..1 how stormy (deck darkness, wind) */
  storm: number;
  /** fog 0..1 */
  fog: number;
  /** cloud base and top altitude (m above sea level) */
  base: number;
  top: number;
  /** wind direction (radians, world xz) and strength 0..1 */
  windDir: number;
  wind: number;
}

export interface Phase { name: string; label: string; rain: number; cover: number; minutes: number }

/** The cycle (requirement §9). minutes: how long the phase lasts in real time. */
export const CYCLE: Phase[] = [
  { name: 'clear', label: '맑음', rain: 0, cover: 0.18, minutes: 2.5 },
  { name: 'cloudy', label: '흐림', rain: 0.08, cover: 0.7, minutes: 2 },
  { name: 'light', label: '약한 비', rain: 0.4, cover: 0.84, minutes: 3 },
  { name: 'heavy', label: '강한 비', rain: 0.68, cover: 0.92, minutes: 3.5 },
  { name: 'storm', label: '폭우', rain: 0.95, cover: 0.97, minutes: 4 },
  { name: 'clearing', label: '비가 그침', rain: 0.12, cover: 0.45, minutes: 2.5 },
];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function labelFor(rain: number, cover: number) {
  if (rain > 0.82) return '폭우';
  if (rain > 0.55) return '강한 비';
  if (rain > 0.22) return '약한 비';
  if (rain > 0.03) return cover > 0.5 ? '이슬비' : '비가 그침';
  return cover > 0.45 ? '흐림' : '맑음';
}

/** Flight ability for a power value (the rain strength the body has stored), interpolated between the rows. */
export function powerAt(power: number, levels: PowerLevel[] = FLIGHT.levels): PowerLevel {
  const L = levels;
  if (power <= L[0].rain) return { ...L[0] };
  for (let i = 1; i < L.length; i++) {
    if (power <= L[i].rain) {
      const t = (power - L[i - 1].rain) / (L[i].rain - L[i - 1].rain), a = L[i - 1], b = L[i];
      return { rain: power, maxSpeed: lerp(a.maxSpeed, b.maxSpeed, t), cruiseSpeed: lerp(a.cruiseSpeed, b.cruiseSpeed, t), accel: lerp(a.accel, b.accel, t), climb: lerp(a.climb, b.climb, t), ceiling: lerp(a.ceiling, b.ceiling, t) };
    }
  }
  return { ...L[L.length - 1] };
}

export class Weather {
  /** index into CYCLE of the phase we are heading to */
  phase = 3;
  /** seconds spent in the current phase */
  private t = 0;
  auto = true;
  /** set by hand: a target that holds until the next change */
  private manual: Phase | null = null;
  readonly state: WeatherState = { rain: 0.6, cover: 0.75, wet: 0.7, storm: 0.3, fog: 0.05, base: 330, top: 1250, windDir: 0.6, wind: 0.3 };
  /** smoothed flight power (0..1, in rain units) */
  power = 0.6;
  private gust = 0;
  private elapsed = 0;

  get target(): Phase { return this.manual ?? CYCLE[this.phase]; }
  get label() { return labelFor(this.state.rain, this.state.cover); }

  /** R: step to the next phase immediately (it still blends over a few seconds). */
  next() {
    this.manual = null;
    this.phase = (this.phase + 1) % CYCLE.length;
    this.t = 0;
  }
  set(name: string) {
    const i = CYCLE.findIndex((p) => p.name === name);
    if (i >= 0) { this.phase = i; this.t = 0; this.manual = null; }
  }

  /**
   * Advance the weather. altitude: the player's height above sea level — above the cloud base the stored
   * flight power is kept instead of following the (unseen) rain.
   */
  update(dt: number, altitude: number) {
    this.elapsed += dt;
    const s = this.state, target = this.target;
    if (this.auto && !this.manual) {
      this.t += dt;
      if (this.t > target.minutes * 60) this.next();
    }
    // the rain eases towards its target over ~20 s; the clouds lead it a little
    const k = 1 - Math.exp(-dt / 18), kc = 1 - Math.exp(-dt / 14);
    // a slow wobble so the rain breathes within a phase (showers in the downpour)
    const wobble = target.rain > 0.2 ? 0.07 * Math.sin(this.elapsed * 0.11) + 0.04 * Math.sin(this.elapsed * 0.37 + 1.3) : 0;
    s.rain = clamp01(lerp(s.rain, clamp01(target.rain + wobble), k));
    s.cover = clamp01(lerp(s.cover, target.cover, kc));
    // streets soak quickly and dry slowly
    const wetTarget = clamp01(s.rain * 1.5);
    s.wet = lerp(s.wet, wetTarget, 1 - Math.exp(-dt / (wetTarget > s.wet ? 25 : 120)));
    s.storm = clamp01((s.rain - 0.45) / 0.5);
    s.fog = 0.04 + 0.3 * s.storm + 0.1 * clamp01(s.rain * 2);
    // a heavier rain hangs a lower, thicker deck
    s.base = lerp(420, 300, s.storm);
    s.top = lerp(1050, 1300, s.storm);
    this.gust = lerp(this.gust, Math.sin(this.elapsed * 0.23) * 0.5 + Math.sin(this.elapsed * 0.071) * 0.5, 1 - Math.exp(-dt));
    s.wind = clamp01(0.15 + 0.55 * s.storm + 0.15 * this.gust);
    s.windDir = 0.6 + 0.4 * Math.sin(this.elapsed * 0.01);

    // flight power follows the rain gently; above the cloud base it is held (the body remembers the rain)
    const above = altitude > s.base;
    if (!(above && FLIGHT.keepPowerAboveClouds)) {
      this.power = lerp(this.power, s.rain, 1 - Math.exp(-dt * FLIGHT.powerFollowRate));
    } else if (s.rain > this.power) {
      this.power = lerp(this.power, s.rain, 1 - Math.exp(-dt * FLIGHT.powerFollowRate));
    }
  }

  /** The current flight ability. */
  ability() { return powerAt(this.power); }
}
