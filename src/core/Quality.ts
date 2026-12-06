// Graphics presets (Low / Medium / High / Ultra) and an automatic mode that steps between them by the
// frame rate it measures. Defaults are tuned for Apple Silicon Macs (Retina screens: the pixel ratio is the
// biggest lever, so it is capped well under the screen's own).
import type { CityQuality } from '../city/City';

export type QualityName = 'low' | 'medium' | 'high' | 'ultra';
export const QUALITY_NAMES: QualityName[] = ['low', 'medium', 'high', 'ultra'];
export const QUALITY_LABELS: Record<QualityName, string> = { low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' };

export const PRESETS: Record<QualityName, CityQuality & { rain: number; people: number }> = {
  low: { pixelRatio: 0.85, shadows: 1024, clouds: 'low', ao: false, reflections: false, waterMirror: false, viewRadius: 600, cars: 120, people: 0.4, antialias: 'smaa', rain: 0.6 },
  medium: { pixelRatio: 1, shadows: 2048, clouds: 'medium', ao: true, reflections: true, waterMirror: false, viewRadius: 750, cars: 260, people: 0.7, antialias: 'smaa', rain: 0.8 },
  high: { pixelRatio: 1.35, shadows: 2048, clouds: 'high', ao: true, reflections: true, waterMirror: true, viewRadius: 900, cars: 450, people: 1, antialias: 'smaa', rain: 1 },
  ultra: { pixelRatio: 2, shadows: 4096, clouds: 'ultra', ao: true, reflections: true, waterMirror: true, viewRadius: 1200, cars: 700, people: 1, antialias: 'smaa', rain: 1 },
};

/** A first guess from what the browser tells us about the machine. */
export function guessQuality(renderer: { getContext(): WebGLRenderingContext | WebGL2RenderingContext }): QualityName {
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)).toLowerCase();
  if (/swiftshader|llvmpipe|software/.test(name)) return 'low';
  if (/apple m[2-9] (pro|max|ultra)|apple m[3-9]|rtx [3-5]0[6-9]0|rx [67][89]00/.test(name)) return 'high';
  if (/apple|rtx|radeon rx|arc a7/.test(name)) return 'medium';
  return 'medium';
}

/** Watches the frame rate and suggests stepping the preset down (or back up) when it stays off target. */
export class AutoQuality {
  private samples: number[] = [];
  private cooldown = 6;
  constructor(public current: QualityName, public enabled = true, private max: QualityName = 'high') {}

  /** dt: frame time (s). Returns a new preset when a change is due, else null. */
  update(dt: number): QualityName | null {
    if (!this.enabled) return null;
    this.cooldown -= dt;
    this.samples.push(dt);
    if (this.samples.length < 150) return null;
    const sorted = [...this.samples].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    this.samples.length = 0;
    if (this.cooldown > 0) return null;
    const fps = 1 / median, i = QUALITY_NAMES.indexOf(this.current);
    if (fps < 40 && i > 0) { this.cooldown = 8; return (this.current = QUALITY_NAMES[i - 1]); }
    if (fps > 58 && i < QUALITY_NAMES.indexOf(this.max)) { this.cooldown = 20; return (this.current = QUALITY_NAMES[i + 1]); }
    return null;
  }
}
